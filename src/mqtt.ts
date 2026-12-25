// Canal de mensagens da versão online: MQTT sobre WebSocket seguro
// (wss) em servidores públicos gratuitos, sem conta e sem senha.
// O jogo conecta em TODOS os servidores da lista ao mesmo tempo e
// publica em todos: quem cria a mesa e quem entra pelo link caem na
// mesma sala mesmo se um servidor estiver fora do ar ou bloqueado na
// rede de alguém. Mensagens duplicadas são descartadas na camada do
// jogo (onlineApi.ts) pelo id/versão de cada mensagem.
//
// Porta 443 primeiro: redes de celular, Wi-Fi de escola/trabalho e
// navegadores bloqueiam portas incomuns (8084/8884/8081) com
// frequência — era isso que fazia o convidado ver "sala não
// encontrada" mesmo com o anfitrião aberto. Os servidores de porta
// incomum continuam na lista como reserva.
//
// Cliente MQTT 3.1.1 mínimo, escrito para o jogo: CONNECT, SUBSCRIBE,
// PUBLISH QoS 1 (com confirmação), mensagens retidas e PING.

export type MqttMsg = { topic: string; payload: string; retained: boolean };

export const BROKERS = [
  "wss://mqtt.eclipseprojects.io:443/mqtt",
  "wss://mqtt.iotbhai.io:443/mqtt",
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker-cn.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://test.mosquitto.org:8081/mqtt",
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function varint(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}
function mqttStr(s: string): number[] {
  const b = enc.encode(s);
  return [(b.length >> 8) & 255, b.length & 255, ...b];
}
function packet(type: number, body: number[]): Uint8Array {
  return new Uint8Array([type, ...varint(body.length), ...body]);
}

type WsLike = {
  binaryType: string;
  readyState?: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  send(data: Uint8Array): void;
  close(): void;
};

class MqttClient {
  private ws: WsLike | null = null;
  private buf = new Uint8Array(0);
  private nextId = 1;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  connected = false;
  connecting = false;
  private attempt = 0;
  // Geração da tentativa atual: eventos de um socket antigo (erro,
  // fechamento tardio) nunca derrubam a conexão nova que já entrou.
  private generation = 0;
  // Publicações feitas enquanto este servidor ainda conecta ficam na
  // fila e saem assim que ele entra — nada se perde no arranque.
  private queue: { topic: string; payload: string; retained: boolean }[] = [];
  onMessage: (m: MqttMsg) => void = () => {};
  onConnect: () => void = () => {};
  onClose: () => void = () => {};

  constructor(
    private url: string,
    private clientId: string,
    private wsFactory: (url: string) => WsLike,
  ) {}

  connect(timeoutMs = 8000): Promise<boolean> {
    if (this.connected) return Promise.resolve(true);
    if (this.connecting) return Promise.resolve(false);
    this.connecting = true;
    const gen = ++this.generation;
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (!done) { done = true; if (gen === this.generation) this.connecting = false; resolve(ok); }
      };
      let ws: WsLike;
      try { ws = this.wsFactory(this.url); } catch { finish(false); return; }
      this.ws = ws;
      this.buf = new Uint8Array(0);
      try { ws.binaryType = "arraybuffer"; } catch { /* ignore */ }
      const to = setTimeout(() => {
        if (gen !== this.generation) return;
        try { ws.close(); } catch { /* ignore */ }
        finish(false);
      }, timeoutMs);
      ws.onopen = () => {
        if (gen !== this.generation) return;
        // Id novo a cada tentativa: uma conexão antiga meio-aberta
        // com o mesmo id faz o servidor derrubar a nova.
        this.attempt += 1;
        const body = [...mqttStr("MQTT"), 4, 0x02, 0, 30,
          ...mqttStr(`${this.clientId}-${this.attempt}`)];
        try { ws.send(packet(0x10, body)); } catch { /* ignore */ }
      };
      ws.onmessage = (ev) => {
        if (gen !== this.generation) return;
        const data = ev.data instanceof Uint8Array ? ev.data : new Uint8Array(ev.data as ArrayBuffer);
        const merged = new Uint8Array(this.buf.length + data.length);
        merged.set(this.buf);
        merged.set(data, this.buf.length);
        this.buf = merged;
        this.drain((type, body) => {
          if (type === 0x20) { // CONNACK
            clearTimeout(to);
            // Código de retorno != 0: o servidor recusou (ex.: pede
            // senha). Não conta como conectado.
            if ((body[1] ?? 0) !== 0) {
              try { ws.close(); } catch { /* ignore */ }
              finish(false);
              return;
            }
            this.connected = true;
            finish(true);
            this.onConnect();
            const queued = this.queue;
            this.queue = [];
            for (const q of queued) this.publish(q.topic, q.payload, q.retained);
            if (this.pingTimer) clearInterval(this.pingTimer);
            this.pingTimer = setInterval(() => {
              try { ws.send(packet(0xc0, [])); } catch { /* ignore */ }
            }, 20000);
          }
        });
      };
      ws.onerror = () => {
        if (gen !== this.generation) return;
        clearTimeout(to);
        try { ws.close(); } catch { /* ignore */ }
        finish(false);
      };
      ws.onclose = () => {
        if (gen !== this.generation) return;
        const was = this.connected;
        this.connected = false;
        if (this.pingTimer) clearInterval(this.pingTimer);
        clearTimeout(to);
        finish(false);
        if (was) this.onClose();
      };
    });
  }

  private drain(onPacket?: (type: number, body: Uint8Array) => void) {
    for (;;) {
      if (this.buf.length < 2) return;
      let mult = 1, len = 0, i = 1, b = 0;
      do {
        if (i >= this.buf.length) return;
        b = this.buf[i++] as number;
        len += (b & 0x7f) * mult;
        mult *= 128;
      } while (b & 0x80);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] as number;
      const body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      onPacket?.(type, body);
      if ((type & 0xf0) === 0x30) { // PUBLISH
        const qos = (type >> 1) & 3;
        const retained = !!(type & 1);
        const tlen = ((body[0] as number) << 8) | (body[1] as number);
        const topic = dec.decode(body.slice(2, 2 + tlen));
        let off = 2 + tlen;
        if (qos > 0) {
          const pid = ((body[off] as number) << 8) | (body[off + 1] as number);
          off += 2;
          if (qos === 1) {
            try { this.ws?.send(packet(0x40, [(pid >> 8) & 255, pid & 255])); } catch { /* ignore */ }
          }
        }
        this.onMessage({ topic, payload: dec.decode(body.slice(off)), retained });
      }
    }
  }

  subscribe(topic: string) {
    if (!this.connected || !this.ws) return;
    const id = (this.nextId = (this.nextId % 60000) + 1);
    try { this.ws.send(packet(0x82, [(id >> 8) & 255, id & 255, ...mqttStr(topic), 1])); } catch { /* ignore */ }
  }

  unsubscribe(topic: string) {
    if (!this.connected || !this.ws) return;
    const id = (this.nextId = (this.nextId % 60000) + 1);
    try { this.ws.send(packet(0xa2, [(id >> 8) & 255, id & 255, ...mqttStr(topic)])); } catch { /* ignore */ }
  }

  publish(topic: string, payload: string, retained = false) {
    if (!this.connected || !this.ws) {
      // Ainda conectando (ou reconectando): guarda para enviar ao
      // entrar, em vez de perder o anúncio/pedido. Só a versão mais
      // nova de cada tópico fica na fila — nada de despejar dezenas
      // de estados velhos (grandes) quando o servidor volta.
      const old = this.queue.findIndex((q) => q.topic === topic);
      if (old >= 0) this.queue[old] = { topic, payload, retained };
      else if (this.queue.length < 40) this.queue.push({ topic, payload, retained });
      return;
    }
    const id = (this.nextId = (this.nextId % 60000) + 1);
    const body = [...mqttStr(topic), (id >> 8) & 255, id & 255, ...enc.encode(payload)];
    try { this.ws.send(packet(0x32 | (retained ? 1 : 0), body)); } catch { /* ignore */ }
  }

  close() {
    this.generation += 1;
    try { this.ws?.close(); } catch { /* ignore */ }
    this.connected = false;
    this.connecting = false;
    this.queue = [];
    if (this.pingTimer) clearInterval(this.pingTimer);
  }
}

// Pool: um cliente por servidor público, todos ao mesmo tempo.
// Assinaturas são refeitas a cada (re)conexão; publicações vão para
// todos os servidores conectados. Se um servidor cair, reconecta
// sozinho com espera crescente.
export class MqttPool {
  private clients: MqttClient[] = [];
  private subscriptions = new Set<string>();
  private closed = false;
  onMessage: (m: MqttMsg) => void = () => {};
  // Chamado a cada servidor que (re)conecta: a camada do jogo
  // republica o anúncio/estado da mesa nesse servidor novo, porque
  // servidores públicos nem sempre guardam mensagens retidas.
  onBrokerConnect: () => void = () => {};

  constructor(private wsFactory?: (url: string) => WsLike) {}

  private factory(url: string): WsLike {
    if (this.wsFactory) return this.wsFactory(url);
    return new WebSocket(url, ["mqtt"]) as unknown as WsLike;
  }

  get connectedCount() {
    return this.clients.filter((c) => c.connected).length;
  }

  // Resolve true assim que pelo menos um servidor conectar.
  async start(): Promise<boolean> {
    if (this.clients.length) return this.connectedCount > 0;
    this.closed = false;
    const tag = Math.random().toString(36).slice(2, 10);
    let resolveFirst: (ok: boolean) => void = () => {};
    const first = new Promise<boolean>((r) => { resolveFirst = r; });
    let pending = BROKERS.length;
    for (const url of BROKERS) {
      const client = new MqttClient(url, `mm-${tag}-${Math.random().toString(36).slice(2, 8)}`,
        (u) => this.factory(u));
      client.onMessage = (m) => this.onMessage(m);
      client.onConnect = () => {
        for (const topic of this.subscriptions) client.subscribe(topic);
        resolveFirst(true);
        this.onBrokerConnect();
      };
      client.onClose = () => { if (!this.closed) this.reconnect(client, 2000); };
      this.clients.push(client);
      void client.connect().then((ok) => {
        pending -= 1;
        if (!ok && !this.closed) this.reconnect(client, 2500);
        if (pending === 0 && this.connectedCount === 0) resolveFirst(false);
      });
    }
    // Não trava a tela esperando servidor morto: 2,5s no máximo.
    // Quem chama repete a pergunta até achar a mesa, então um
    // servidor que conecta depois entra no jogo pelo onBrokerConnect.
    return Promise.race([first, new Promise<boolean>((r) => setTimeout(() => r(this.connectedCount > 0), 2500))]);
  }

  private reconnect(client: MqttClient, delay: number) {
    setTimeout(() => {
      if (this.closed || client.connected || client.connecting) return;
      void client.connect().then((ok) => {
        if (!ok && !this.closed) this.reconnect(client, Math.min(delay * 1.6, 30000));
      });
    }, delay);
  }

  // Celular acordou / aba voltou / rede voltou: tenta reconectar
  // agora, sem esperar o próximo ciclo de espera.
  wake() {
    if (this.closed) return;
    for (const c of this.clients) {
      if (!c.connected && !c.connecting) {
        void c.connect().then((ok) => {
          if (!ok && !this.closed) this.reconnect(c, 4000);
        });
      }
    }
  }

  subscribe(topic: string) {
    if (this.subscriptions.has(topic)) return;
    this.subscriptions.add(topic);
    for (const c of this.clients) c.subscribe(topic);
  }

  // Tópico de resposta já usado sai da lista: sem isso, cada ação
  // deixava uma assinatura eterna e reconectar virava uma tempestade
  // de reassinações no celular.
  unsubscribe(topic: string) {
    if (!this.subscriptions.delete(topic)) return;
    for (const c of this.clients) c.unsubscribe(topic);
  }

  publish(topic: string, payload: string, retained = false) {
    for (const c of this.clients) c.publish(topic, payload, retained);
  }

  close() {
    this.closed = true;
    for (const c of this.clients) c.close();
    this.clients = [];
    this.subscriptions.clear();
  }
}
