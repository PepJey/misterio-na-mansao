# Mistério na Mansão 🕯️

Jogo de dedução social online para jogar pelo celular com amigos.
Um é o Detetive, um é o Assassino secreto, e o Detetive prende quem
tiver menos credibilidade.

**Jogar:** https://pepjey.github.io/misterio-na-mansao/

## Como funciona

- Escreva seu nome, toque em **🏰 Criar mesa** e mande o **link da
  sala** (botões de copiar/WhatsApp na sala de espera) para as pessoas.
- Quem abre o link só escreve o nome e já está no jogo, na mesma mesa,
  com seu próprio bonequinho, cartas e credibilidade. Sem cadastro.
- Mínimo de 4 jogadores para começar. Se faltar gente, dá para
  completar com robôs — robô é opcional, nunca obrigatório.
- A mesa fica online no aparelho de quem criou, enquanto ele estiver
  com o jogo aberto. Se fechar, é só reabrir o jogo que a mesma mesa
  volta (mesmo código, mesmos jogadores).
- **📺 TV como mesa:** na sala de espera, toque em **Copiar link da
  TV como mesa** e abra esse link (`?tv=CÓDIGO`) no navegador da TV —
  ela vira o tabuleiro público (mapa, peões, Evento, conversa), sem
  cartas nem identidades secretas. Link dos jogadores é `?sala=CÓDIGO`.

Não há servidor pago nem conta: os aparelhos conversam pela internet
por servidores públicos gratuitos de mensagens (MQTT sobre WebSocket,
vários ao mesmo tempo), e cada jogador recebe só a sua visão do jogo,
criptografada de ponta a ponta entre o anfitrião e ele.

## Código

- `src/App.tsx` — a tela do jogo (celular e TV)
- `src/engine.ts` — motor de regras (papéis, rodadas, provas,
  credibilidade, cartas de Ação/Evento/Detetive, robôs)
- `src/onlineApi.ts` — salas online: anfitrião no aparelho de quem
  cria a mesa, convidados entram pelo link, visão de cada jogador
  criptografada (ECDH + AES-GCM)
- `src/mqtt.ts` — canal de mensagens (cliente MQTT mínimo sobre
  WebSocket seguro, vários servidores públicos ao mesmo tempo)
- `index.html`, `app.js`, `app.css`, `assets.js` — o site publicado
  (GitHub Pages), gerado a partir de `src/`

Para gerar o site de novo:

```sh
bun install
bun scripts/build.mjs
```
