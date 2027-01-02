import { audioClips, voiceClips, diceSound } from "./assets";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// FILA ÚNICA DE APRESENTAÇÃO (Yuri, 02/01): "dois carros andando
// junto na pista quando deveriam andar um atrás do outro".
// Cena, narração, dado, movimento, discussão, investigação,
// votação e final entram TODOS nesta fila, na ordem em que
// aconteceram: cena aparece → fala toca → fala termina →
// animação/resultado → só então a próxima etapa/botão/robô.
// Nenhuma fala sobre outra fala e o jogo não anda por baixo da
// narração. Intervir PAUSA a etapa atual (sem perder nada), a
// intervenção entra na frente como etapa prioritária e depois a
// etapa interrompida continua de onde parou. Se uma fala falhar
// ou passar do tempo dela, o vigia avança a fila; silenciar não
// trava nada (a fala some, a cena visual segue no tempo dela).
export type SceneClipKey = keyof typeof audioClips;

export const SCENE_CLIP_LABELS: Record<SceneClipKey, string> = {
  inicioRodada: "início da rodada",
  votacaoFinal: "votação final",
  prisao: "voz de prisão",
  pistaEncontrada: "pista encontrada",
  intervencao: "pausa de intervenção",
  vitoriaDetetive: "vitória do Detetive",
  vitoriaAssassino: "vitória do Assassino",
  confrontoEmocao: "confronto com emoção",
  interrogacaoEmocao: "interrogação com emoção",
  eventoEmocao: "Evento com emoção (reserva, se o aparelho não tiver voz)",
  boasVindasAlegre: "boas-vindas (voz alegre)",
  boasVindasNarrador1: "boas-vindas (narrador, parte 1)",
  boasVindasNarrador2: "boas-vindas (narrador, parte 2)",
  boasVindasNarrador3: "boas-vindas (narrador, parte 3)",
  alguemIntervindo: "alguém está intervindo",
};

// Ritmo pausado (Yuri: estava rápido e confuso): os áudios com
// emoção tocam na velocidade natural, sem acelerar.
export const SCENE_CLIP_RATE = 1;

// Janela em que o barulho dos dados manda: a narração do
// resultado só entra DEPOIS do barulho (fila única), então nada
// nasce em volume cheio por cima do dado engolindo o som.
let diceDuckUntil = 0;
const narrationVolumeNow = () => (Date.now() < diceDuckUntil ? 0.16 : 1);
const activeAudios = new Set<HTMLAudioElement>();

export type PresentationKind =
  | "fala" | "cena" | "dados" | "evento" | "discussao"
  | "final" | "pista" | "peao" | "abertura" | "intervencao";

export type PresentationControl = {
  readonly key: string;
  readonly label: string;
  readonly kind: PresentationKind;
  readonly skipped: boolean;
  readonly paused: boolean;
  readonly muted: boolean;
  sleep: (ms: number) => Promise<void>;
  onCancel: (cb: () => void) => void;
  onPause: (cb: () => void) => void;
  onResume: (cb: () => void) => void;
  onMute: (cb: () => void) => void;
};

export type PresentationState = {
  busy: boolean;
  paused: boolean;
  priorityBusy: boolean;
  currentKey: string | null;
  currentLabel: string | null;
  currentKind: PresentationKind | null;
  expectedMs: number;
  startedAt: number | null;
  queueLength: number;
};

export type PresentationTimelineEvent = {
  t: number;
  type: "inicio" | "fim" | "pausa" | "retoma" | "pulado" | "vigia" | "silenciado" | "som-dados";
  key: string;
  kind: string;
  label: string;
};

type Sleeper = {
  remaining: number;
  startedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  fire: () => void;
};

type PresentationTask = {
  key: string;
  label: string;
  kind: PresentationKind;
  expectedMs: number;
  priority: boolean;
  lane: "principal" | "prioridade";
  run: (ctl: PresentationControl) => Promise<boolean>;
  resolve: (ok: boolean) => void;
  promise: Promise<boolean>;
  startedAt: number | null;
  pauseStartedAt: number | null;
  pausedMs: number;
  skipped: boolean;
  done: boolean;
  cancelCbs: Set<() => void>;
  pauseCbs: Set<() => void>;
  resumeCbs: Set<() => void>;
  muteCbs: Set<() => void>;
  sleepers: Set<Sleeper>;
  watchdog: Sleeper | null;
  ctl: PresentationControl;
};

const SPEECH_KINDS = new Set<PresentationKind>(["fala", "abertura", "intervencao"]);
let narrationMuted = false;
let presentationPaused = false;
let pendingResume = false;
let currentTask: PresentationTask | null = null;
let priorityTask: PresentationTask | null = null;
const taskQueue: PresentationTask[] = [];
const priorityQueue: PresentationTask[] = [];
const tasksByKey = new Map<string, PresentationTask>();
const completedKeys = new Set<string>();
const presentationListeners = new Set<(state: PresentationState) => void>();
const timeline: PresentationTimelineEvent[] = [];

function logTimeline(type: PresentationTimelineEvent["type"], task: { key: string; kind: string; label: string }) {
  timeline.push({ t: Date.now(), type, key: task.key, kind: task.kind, label: task.label });
  if (timeline.length > 600) timeline.splice(0, timeline.length - 600);
  try {
    (window as S).__mansaoPresentationTimeline = timeline;
    (window as S).__mansaoPresentationQueue = getPresentationState();
  } catch { /* ignore */ }
}
export function logPresentationEvent(
  type: PresentationTimelineEvent["type"], key: string, kind: string, label: string,
) {
  logTimeline(type, { key, kind, label });
}
export function getPresentationTimeline(): PresentationTimelineEvent[] {
  return timeline.map((e) => ({ ...e }));
}
export function resetPresentationTimeline() {
  timeline.length = 0;
  try { (window as S).__mansaoPresentationTimeline = timeline; } catch { /* ignore */ }
}
try {
  (window as S).__mansaoPresentationTimeline = timeline;
  (window as S).__mansaoPresentationReset = resetPresentationTimeline;
} catch { /* ignore */ }

export function getPresentationState(): PresentationState {
  const active = priorityTask ?? currentTask;
  return {
    busy: !!(currentTask || priorityTask || taskQueue.length || priorityQueue.length),
    paused: presentationPaused,
    priorityBusy: !!(priorityTask || priorityQueue.length),
    currentKey: active?.key ?? null,
    currentLabel: active?.label ?? null,
    currentKind: active?.kind ?? null,
    expectedMs: active?.expectedMs ?? 0,
    startedAt: active?.startedAt ?? null,
    queueLength: taskQueue.length + priorityQueue.length,
  };
}
function notifyPresentation() {
  const state = getPresentationState();
  try { (window as S).__mansaoPresentationQueue = state; } catch { /* ignore */ }
  presentationListeners.forEach((cb) => { try { cb(state); } catch { /* ignore */ } });
}
export function subscribePresentation(cb: (state: PresentationState) => void): () => void {
  presentationListeners.add(cb);
  cb(getPresentationState());
  return () => { presentationListeners.delete(cb); };
}
// Compatibilidade com a tela: "narração ocupada" agora é a fila
// inteira ocupada (cena/dado/discussão também seguram o jogo).
export function subscribeNarration(cb: (busy: boolean, expectedMs: number) => void): () => void {
  return subscribePresentation((state) => cb(state.busy, state.expectedMs));
}
export function isPresentationBusy(): boolean { return getPresentationState().busy; }
export function isPresentationPaused(): boolean { return presentationPaused; }
export function isNarrating(): boolean { return isPresentationBusy(); }
export function expectedSpeechMs(text: string): number {
  return Math.min(60000, 2500 + text.length * 82);
}

function armSleeper(task: PresentationTask, sleeper: Sleeper) {
  if (task.done || sleeper.timer) return;
  if (task.lane === "principal" && presentationPaused) return;
  sleeper.startedAt = Date.now();
  sleeper.timer = setTimeout(() => {
    sleeper.timer = null;
    task.sleepers.delete(sleeper);
    if (task.watchdog === sleeper) task.watchdog = null;
    sleeper.fire();
  }, Math.max(0, sleeper.remaining));
}
function freezeSleeper(sleeper: Sleeper | null) {
  if (!sleeper || !sleeper.timer) return;
  clearTimeout(sleeper.timer);
  sleeper.timer = null;
  sleeper.remaining = Math.max(0, sleeper.remaining - (Date.now() - sleeper.startedAt));
}
function makeControl(task: PresentationTask): PresentationControl {
  return {
    key: task.key,
    label: task.label,
    kind: task.kind,
    get skipped() { return task.skipped; },
    get paused() { return task.lane === "principal" && presentationPaused; },
    get muted() { return narrationMuted; },
    sleep: (ms: number) => new Promise<void>((resolve) => {
      if (task.done || task.skipped || ms <= 0) { resolve(); return; }
      const sleeper: Sleeper = { remaining: ms, startedAt: Date.now(), timer: null, fire: resolve };
      task.sleepers.add(sleeper);
      armSleeper(task, sleeper);
    }),
    onCancel: (cb) => { if (task.skipped) { try { cb(); } catch { /* ignore */ } } else task.cancelCbs.add(cb); },
    onPause: (cb) => { task.pauseCbs.add(cb); },
    onResume: (cb) => { task.resumeCbs.add(cb); },
    onMute: (cb) => { task.muteCbs.add(cb); },
  };
}

function finishTask(task: PresentationTask, ok: boolean, reason?: "pulado" | "vigia" | "silenciado") {
  if (task.done) return;
  task.done = true;
  freezeSleeper(task.watchdog);
  task.watchdog = null;
  for (const sleeper of [...task.sleepers]) {
    freezeSleeper(sleeper);
    task.sleepers.delete(sleeper);
    try { sleeper.fire(); } catch { /* ignore */ }
  }
  if (currentTask === task) currentTask = null;
  if (priorityTask === task) priorityTask = null;
  tasksByKey.delete(task.key);
  completedKeys.add(task.key);
  if (completedKeys.size > 500) {
    const oldest = completedKeys.values().next().value;
    if (oldest) completedKeys.delete(oldest);
  }
  logTimeline(reason ?? "fim", task);
  task.resolve(ok);
  notifyPresentation();
  pumpQueue();
}
function cancelTask(task: PresentationTask, reason: "pulado" | "vigia" | "silenciado" = "pulado") {
  if (task.done) return;
  task.skipped = true;
  task.cancelCbs.forEach((cb) => { try { cb(); } catch { /* ignore */ } });
  finishTask(task, false, reason);
}
function startTask(task: PresentationTask) {
  task.startedAt = Date.now();
  if (task.lane === "prioridade") priorityTask = task;
  else currentTask = task;
  logTimeline("inicio", task);
  notifyPresentation();
  if (task.expectedMs > 0) {
    // Vigia: passou do tempo esperado + folga sem terminar, a
    // fila anda sozinha — nunca trava esperando o narrador.
    const watchdogMs = Math.min(120000, task.expectedMs + Math.max(6000, task.expectedMs * 0.6));
    const sleeper: Sleeper = {
      remaining: watchdogMs, startedAt: Date.now(), timer: null,
      fire: () => cancelTask(task, "vigia"),
    };
    task.watchdog = sleeper;
    task.sleepers.add(sleeper);
    armSleeper(task, sleeper);
  }
  void (async () => {
    let ok = false;
    try { ok = await task.run(task.ctl); } catch { ok = false; }
    finishTask(task, ok && !task.skipped);
  })();
}
function pumpQueue() {
  // Prioridade (intervenção) só fura com a fila principal
  // pausada ou livre — nunca fala por cima de outra fala.
  if (!priorityTask && priorityQueue.length && (presentationPaused || !currentTask)) {
    startTask(priorityQueue.shift() as PresentationTask);
    return;
  }
  if (!presentationPaused && !currentTask && !priorityTask && taskQueue.length) {
    startTask(taskQueue.shift() as PresentationTask);
    return;
  }
  if (pendingResume && !priorityTask && !priorityQueue.length && presentationPaused) {
    pendingResume = false;
    doResumePresentation();
  }
}

export function enqueuePresentation(opts: {
  key: string;
  label: string;
  kind: PresentationKind;
  expectedMs?: number;
  priority?: boolean;
  run: (ctl: PresentationControl) => Promise<boolean>;
}): Promise<boolean> {
  const existing = tasksByKey.get(opts.key);
  if (existing) return existing.promise;
  if (completedKeys.has(opts.key)) return Promise.resolve(true);
  let resolveFn: (ok: boolean) => void = () => {};
  const promise = new Promise<boolean>((resolve) => { resolveFn = resolve; });
  const task: PresentationTask = {
    key: opts.key,
    label: opts.label,
    kind: opts.kind,
    expectedMs: opts.expectedMs ?? 12000,
    priority: !!opts.priority,
    lane: opts.priority ? "prioridade" : "principal",
    run: opts.run,
    resolve: resolveFn,
    promise,
    startedAt: null,
    pauseStartedAt: null,
    pausedMs: 0,
    skipped: false,
    done: false,
    cancelCbs: new Set(),
    pauseCbs: new Set(),
    resumeCbs: new Set(),
    muteCbs: new Set(),
    sleepers: new Set(),
    watchdog: null,
    ctl: null as unknown as PresentationControl,
  };
  task.ctl = makeControl(task);
  tasksByKey.set(task.key, task);
  if (task.priority) priorityQueue.push(task);
  else taskQueue.push(task);
  notifyPresentation();
  pumpQueue();
  return promise;
}

// Apertou INTERVIR: a etapa atual congela onde está (áudio
// pausa, relógios da cena param) e nada se perde.
export function pausePresentation() {
  if (presentationPaused) return;
  presentationPaused = true;
  pendingResume = false;
  if (currentTask && !currentTask.done) {
    currentTask.pauseStartedAt = Date.now();
    for (const sleeper of currentTask.sleepers) freezeSleeper(sleeper);
    currentTask.pauseCbs.forEach((cb) => { try { cb(); } catch { /* ignore */ } });
    logTimeline("pausa", currentTask);
  }
  notifyPresentation();
  pumpQueue();
}
function doResumePresentation() {
  if (!presentationPaused) return;
  presentationPaused = false;
  pendingResume = false;
  if (currentTask && !currentTask.done) {
    if (currentTask.pauseStartedAt) {
      currentTask.pausedMs += Date.now() - currentTask.pauseStartedAt;
      currentTask.pauseStartedAt = null;
    }
    logTimeline("retoma", currentTask);
    currentTask.resumeCbs.forEach((cb) => { try { cb(); } catch { /* ignore */ } });
    for (const sleeper of [...currentTask.sleepers]) armSleeper(currentTask, sleeper);
  }
  notifyPresentation();
  pumpQueue();
}
export function resumePresentation() {
  if (!presentationPaused) return;
  if (priorityTask || priorityQueue.length) { pendingResume = true; return; }
  doResumePresentation();
}

// Pular discreto: pula SÓ a etapa atual; a próxima da fila
// entra em seguida, nenhuma etapa legítima é descartada.
export function skipNarration() {
  const active = priorityTask ?? (presentationPaused ? null : currentTask);
  if (active) cancelTask(active, "pulado");
}
export function skipPresentationTask(key: string) {
  const task = tasksByKey.get(key);
  if (!task) return;
  const qi = taskQueue.indexOf(task);
  if (qi >= 0) taskQueue.splice(qi, 1);
  const pi = priorityQueue.indexOf(task);
  if (pi >= 0) priorityQueue.splice(pi, 1);
  cancelTask(task, "pulado");
}
function dropQueuedSpeech() {
  for (const list of [taskQueue, priorityQueue]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const task = list[i] as PresentationTask;
      if (SPEECH_KINDS.has(task.kind)) {
        list.splice(i, 1);
        task.skipped = true;
        finishTask(task, false, "silenciado");
      }
    }
  }
}
export function cancelSpeechOnly() {
  for (const task of [priorityTask, currentTask]) {
    task?.muteCbs.forEach((cb) => { try { cb(); } catch { /* ignore */ } });
  }
  dropQueuedSpeech();
  notifyPresentation();
}
// Silenciar nas configurações: a fala para na hora e nenhuma
// fala enfileirada toca depois; as cenas visuais seguem no
// tempo de leitura delas, sem travar a fila.
export function setNarrationMuted(muted: boolean) {
  narrationMuted = muted;
  if (muted) cancelSpeechOnly();
  notifyPresentation();
}
export function isNarrationMuted(): boolean { return narrationMuted; }
export function stopSceneClips() { cancelSpeechOnly(); }
export function clearPresentationQueue() {
  const queued = [...priorityQueue, ...taskQueue];
  priorityQueue.length = 0;
  taskQueue.length = 0;
  for (const task of queued) {
    task.skipped = true;
    finishTask(task, false, "pulado");
  }
  if (priorityTask) cancelTask(priorityTask, "pulado");
  if (currentTask) cancelTask(currentTask, "pulado");
  presentationPaused = false;
  pendingResume = false;
  completedKeys.clear();
  notifyPresentation();
}
export function waitPresentationIdle(timeoutMs = 8000): Promise<boolean> {
  if (!isPresentationBusy()) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => { off(); resolve(false); }, timeoutMs);
    const off = subscribePresentation((state) => {
      if (!state.busy) { clearTimeout(timer); off(); resolve(true); }
    });
  });
}

let uniqueKeySeq = 0;
const uniqueKey = (prefix: string) => `${prefix}:${Date.now()}:${++uniqueKeySeq}`;

export type NarrationHooks = {
  onStart?: () => void;
  onPhrase?: (index: number, phrase: string, total: number) => void;
  onEnd?: () => void;
  key?: string;
  label?: string;
  kind?: PresentationKind;
  priority?: boolean;
};

// Um arquivo de áudio gravado, tocado até o fim (ou até pular,
// silenciar ou o vigia). Pausa junto com a fila no INTERVIR.
function playAudioSrc(
  src: string,
  ctl: PresentationControl,
  hooks?: { onStart?: () => void; onEnd?: () => void },
): Promise<boolean> {
  if (!src || typeof Audio === "undefined" || ctl.muted || ctl.skipped) {
    hooks?.onEnd?.();
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const audio = new Audio(src);
    activeAudios.add(audio);
    audio.preload = "auto";
    audio.volume = narrationVolumeNow();
    audio.playbackRate = SCENE_CLIP_RATE;
    (audio as S).preservesPitch = true;
    let done = false;
    let started = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      activeAudios.delete(audio);
      hooks?.onEnd?.();
      resolve(ok && !ctl.skipped);
    };
    const stopNow = () => {
      try { audio.pause(); audio.currentTime = 0; } catch { /* ignore */ }
      finish(false);
    };
    ctl.onCancel(stopNow);
    ctl.onMute(stopNow);
    ctl.onPause(() => { try { audio.pause(); } catch { /* ignore */ } });
    ctl.onResume(() => {
      if (done || ctl.skipped || ctl.muted) return;
      // Reteste oficial 2c: fala recomeçando ("A viúva elegante
      // tirou dois... A viúva..."). play() num áudio já terminado
      // REINICIA o trecho do zero — retomar só vale no meio da
      // fala; se já acabou, a etapa fecha sem repetir nada.
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (audio.ended || (dur > 0 && audio.currentTime >= dur - 0.05)) {
        finish(true);
        return;
      }
      if (!audio.paused) return;
      void audio.play().catch(() => finish(false));
    });
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    // Nunca travar esperando o narrador: se o arquivo não
    // começar em 3s, desiste e a fila anda.
    void ctl.sleep(3000).then(() => { if (!started && !done && !ctl.skipped) stopNow(); });
    audio.play().then(() => {
      if (ctl.skipped || ctl.muted) { stopNow(); return; }
      started = true;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : 12000;
      void ctl.sleep(Math.min(45000, Math.max(5000, dur + 4000)))
        .then(() => { if (!done && !ctl.skipped) stopNow(); });
      hooks?.onStart?.();
    }).catch(() => finish(false));
  });
}

export function playSceneClipInline(
  key: SceneClipKey, ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  const src = audioClips[key];
  if (!src) return Promise.resolve(false);
  return playAudioSrc(src, ctl, hooks);
}
export function playSceneClip(key: SceneClipKey, hooks?: NarrationHooks): Promise<boolean> {
  if (narrationMuted) return Promise.resolve(false);
  return enqueuePresentation({
    key: hooks?.key ?? uniqueKey(`clip-${key}`),
    label: hooks?.label ?? SCENE_CLIP_LABELS[key],
    kind: hooks?.kind ?? "fala",
    expectedMs: 12000,
    priority: hooks?.priority,
    run: (ctl) => playSceneClipInline(key, ctl, hooks),
  });
}

// ---------------------------------------------------------------
// Vozes gravadas: narrador, Detetive, personagem homem e
// personagem mulher, em trechos curtos montados em sequência
// dentro da mesma etapa da fila. Nome do jogador nunca é
// falado: personagem quando dá, senão "Jogador 1", "Jogador 2"…
export type VoiceSegment = { key: string; text?: string };
// Prova de execução real (regra do Yuri, 02/01): cada trecho de
// voz que começa/termina fica registrado com a etapa dona dele,
// para conferir clicando/ouvindo que nenhum resultado foi falado
// duas vezes nem recomeçou — sem depender só do código.
export type VoiceTimelineEvent = {
  t: number; type: "inicio" | "fim" | "repetido-ignorado";
  key: string; text: string; taskKey: string;
};
const voiceTimeline: VoiceTimelineEvent[] = [];
function logVoice(type: VoiceTimelineEvent["type"], seg: VoiceSegment, taskKey: string) {
  voiceTimeline.push({ t: Date.now(), type, key: seg.key, text: seg.text ?? "", taskKey });
  if (voiceTimeline.length > 400) voiceTimeline.splice(0, voiceTimeline.length - 400);
  try { (window as S).__mansaoVoiceTimeline = voiceTimeline; } catch { /* ignore */ }
}
export function getVoiceTimeline(): VoiceTimelineEvent[] {
  return voiceTimeline.map((e) => ({ ...e }));
}
// Um mesmo trecho nunca toca duas vezes ao mesmo tempo (reteste
// oficial 2c: "O MÉDICO DA FAMÍLIA O MÉDICO DA FAMÍLIA TIROU 4"):
// se outra etapa já está falando este trecho, a cópia é ignorada.
const activeVoiceKeys = new Set<string>();
export async function playRecordedSequenceInline(
  segments: VoiceSegment[], ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  // Dentro da mesma fala, trecho repetido sai: nome/personagem
  // uma vez só, resultado uma vez só.
  const seenKeys = new Set<string>();
  const usable = segments.filter((seg) => {
    if (!voiceClips[seg.key] || seenKeys.has(seg.key)) return false;
    seenKeys.add(seg.key);
    return true;
  });
  if (!usable.length || typeof Audio === "undefined" || ctl.muted) {
    hooks?.onEnd?.();
    return false;
  }
  let started = false;
  for (let i = 0; i < usable.length; i++) {
    if (ctl.skipped || ctl.muted) break;
    const seg = usable[i] as VoiceSegment;
    if (activeVoiceKeys.has(seg.key)) {
      logVoice("repetido-ignorado", seg, ctl.key);
      continue;
    }
    if (seg.text) hooks?.onPhrase?.(i, seg.text, usable.length);
    activeVoiceKeys.add(seg.key);
    logVoice("inicio", seg, ctl.key);
    try {
      const ok = await playAudioSrc(voiceClips[seg.key] as string, ctl, {
        onStart: () => { if (!started) { started = true; hooks?.onStart?.(); } },
      });
      void ok;
    } finally {
      activeVoiceKeys.delete(seg.key);
      logVoice("fim", seg, ctl.key);
    }
    // Um trecho falhou: segue para o próximo, nunca trava.
  }
  hooks?.onEnd?.();
  return started && !ctl.skipped;
}
export function playRecordedSequence(segments: VoiceSegment[], hooks?: NarrationHooks): boolean {
  const usable = segments.filter((seg) => !!voiceClips[seg.key]);
  if (!usable.length || typeof Audio === "undefined" || narrationMuted) return false;
  const expected = usable.reduce((n, seg) => n + Math.max(1400, (seg.text ?? "").length * 72), 0);
  void enqueuePresentation({
    key: hooks?.key ?? uniqueKey("fala-gravada"),
    label: hooks?.label ?? "fala gravada",
    kind: hooks?.kind ?? "fala",
    expectedMs: expected,
    priority: hooks?.priority,
    run: (ctl) => playRecordedSequenceInline(segments, ctl, hooks),
  });
  return true;
}
const PERSONALITY_ORDER = [
  "A Viúva Elegante", "O Mordomo Fiel", "A Jornalista Curiosa", "O Médico da Família",
  "O Herdeiro Arrogante", "A Governanta Silenciosa", "O Padre Visitante", "A Atriz Famosa",
  "A Herdeira Rebelde", "O Sobrinho Ambicioso",
];
const PROOF_ORDER = ["objeto", "pegada", "anotacao", "testemunha", "dna", "fragmento", "chave", "item", "pista_falsa"];
const DETECTIVE_CARD_ORDER = [
  "testemunha_ocular", "dedo_duro", "mentira_exposta", "falsas_pistas", "jogo_psicologico",
  "pressao_policial", "duvida_razoavel", "infiltrado", "teste_confianca",
  "investigacao_reaberta", "verdade_consequencia", "prova_irrefutavel",
];
export function speakDiceCall(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([{ key: "narrador-role-dados", text: "Rolem os dados, pessoal." }], hooks);
}
function diceResultSegments(
  opts: { personality?: string | null; playerIndex?: number; value: number; callFirst?: boolean },
): VoiceSegment[] {
  const idx = opts.personality ? PERSONALITY_ORDER.indexOf(opts.personality) : -1;
  // Personagem com voz gravada é chamado pelo personagem. Sem
  // voz gravada para ele (Detetive, convidado, rolagem inicial
  // antes das personalidades), o narrador NÃO inventa
  // "Jogador 1" (teste 02/01): fala só o resultado e o nome/
  // personagem fica escrito na cena dos dados.
  const who: VoiceSegment | null = idx >= 0
    ? { key: `narrador-personagem-${idx}`, text: opts.personality ?? "" }
    : null;
  return [
    ...(opts.callFirst ? [{ key: "narrador-role-dados", text: "Rolem os dados, pessoal." }] : []),
    ...(who ? [who] : []),
    { key: "narrador-tirou", text: "tirou" },
    { key: `narrador-numero-${Math.min(6, Math.max(1, opts.value))}`, text: String(opts.value) },
  ];
}
export function speakDiceResult(
  opts: { personality?: string | null; playerIndex?: number; value: number; callFirst?: boolean },
  hooks?: NarrationHooks,
): boolean {
  return playRecordedSequence(diceResultSegments(opts), hooks);
}
// Cada rolagem é falada UMA vez só (reteste oficial 2b: "O
// padre visitante tirou 5. O padre visitante tirou 5."). A
// trava é pelo número da rolagem (seq): cena remontada, fila
// retomada ou estado repetido nunca falam o mesmo resultado
// de novo. Rolagem nova tem seq novo e fala normalmente.
const spokenDiceSeqs = new Set<number>();
export function speakDiceResultInline(
  opts: { personality?: string | null; playerIndex?: number; value: number; callFirst?: boolean; seq?: number },
  ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  if (typeof opts.seq === "number") {
    if (spokenDiceSeqs.has(opts.seq)) return Promise.resolve(false);
    spokenDiceSeqs.add(opts.seq);
    if (spokenDiceSeqs.size > 300) {
      const oldest = spokenDiceSeqs.values().next().value;
      if (oldest !== undefined) spokenDiceSeqs.delete(oldest);
    }
  }
  return playRecordedSequenceInline(diceResultSegments(opts), ctl, hooks);
}
// Apresentação inicial da partida falada na fila (reteste
// oficial 2c: só o dado de ordem foi ouvido, a apresentação não
// foi capturada): o narrador apresenta cada personagem da mesa
// uma vez, com a voz gravada, ANTES dos dados de ordem — dentro
// da mesma etapa, um atrás do outro. Não muda as boas-vindas da
// tela inicial, que continuam só na primeira vez neste aparelho.
const spokenPresentationSeqs = new Set<number>();
export async function speakMatchPresentationInline(
  opts: { personalities: (string | null | undefined)[]; seq?: number },
  ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  if (typeof opts.seq === "number") {
    if (spokenPresentationSeqs.has(opts.seq)) return false;
    spokenPresentationSeqs.add(opts.seq);
  }
  const segments: VoiceSegment[] = [];
  for (const personality of opts.personalities) {
    const idx = personality ? PERSONALITY_ORDER.indexOf(personality) : -1;
    if (idx >= 0) segments.push({ key: `narrador-personagem-${idx}`, text: personality ?? "" });
  }
  if (!segments.length) return false;
  return playRecordedSequenceInline(segments, ctl, hooks);
}
function proofFoundSegments(
  opts: { def?: string | null; roomIndex?: number | null; known?: boolean },
): VoiceSegment[] {
  const proofIdx = opts.def ? PROOF_ORDER.indexOf(opts.def) : -1;
  const segments: VoiceSegment[] = [{ key: "narrador-pista-encontrada", text: "Pista encontrada" }];
  if (opts.known && proofIdx >= 0) segments.push({ key: `narrador-pista-${proofIdx}` });
  if (typeof opts.roomIndex === "number" && opts.roomIndex >= 0 && opts.roomIndex < 12)
    segments.push({ key: `narrador-comodo-${opts.roomIndex}` });
  return segments;
}
export function speakProofFound(
  opts: { def?: string | null; roomIndex?: number | null; known?: boolean },
  hooks?: NarrationHooks,
): boolean {
  return playRecordedSequence(proofFoundSegments(opts), hooks);
}
export function speakProofFoundInline(
  opts: { def?: string | null; roomIndex?: number | null; known?: boolean },
  ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  return playRecordedSequenceInline(proofFoundSegments(opts), ctl, hooks);
}
export function speakDetectiveAnnounce(
  opts: { opening?: boolean; cardDefs?: string[] },
  hooks?: NarrationHooks,
): boolean {
  const segments: VoiceSegment[] = [];
  if (opts.opening) segments.push({ key: "detetive-senta-olhos", text: "Senta. Olha nos meus olhos." });
  segments.push({ key: "detetive-puxei-carta", text: "Puxei esta carta para você:" });
  for (const def of opts.cardDefs ?? []) {
    const idx = DETECTIVE_CARD_ORDER.indexOf(def);
    if (idx >= 0) segments.push({ key: `detetive-carta-${idx}` });
  }
  return playRecordedSequence(segments, hooks);
}
export function speakDetectiveProofQuestion(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([
    { key: "detetive-contar-pista", text: "Você quer me contar mais alguma coisa sobre essa pista?" },
  ], hooks);
}
const DISCUSSION_SEGMENTS: VoiceSegment[] = [
  { key: "narrador-clima-esquentou", text: "O clima esquentou." },
  { key: "narrador-discussao", text: "Discussão na mesa." },
];
export function speakDiscussionScene(hooks?: NarrationHooks): boolean {
  return playRecordedSequence(DISCUSSION_SEGMENTS, hooks);
}
export function speakDiscussionInline(ctl: PresentationControl, hooks?: NarrationHooks): Promise<boolean> {
  return playRecordedSequenceInline(DISCUSSION_SEGMENTS, ctl, hooks);
}
export function speakEventRecorded(def: string, hooks?: NarrationHooks): boolean {
  return playRecordedSequence([{ key: `narrador-evento-${def}` }], hooks);
}
export function speakEventRecordedInline(
  def: string, ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  return playRecordedSequenceInline([{ key: `narrador-evento-${def}` }], ctl, hooks);
}
const SECRET_PASSAGE_SEGMENTS: VoiceSegment[] = [
  { key: "narrador-passagem-secreta", text: "Passagem secreta encontrada." },
];
export function speakSecretPassage(hooks?: NarrationHooks): boolean {
  return playRecordedSequence(SECRET_PASSAGE_SEGMENTS, hooks);
}
export function speakSecretPassageInline(ctl: PresentationControl, hooks?: NarrationHooks): Promise<boolean> {
  return playRecordedSequenceInline(SECRET_PASSAGE_SEGMENTS, ctl, hooks);
}

// Barulho dos dados, sempre que o dado rola (Yuri): o efeito da
// bandeja que ele mandou, o segundo segundo do vídeo (trecho
// de 1s a 2s, 1 segundo final) com volume aumentado
// (assets.ts). Só esse arquivo toca — o som gerado antigo, que
// ele achou horrível, saiu de vez (2a).
let diceAudioCtx: AudioContext | null = null;
function diceContext(): AudioContext | null {
  try {
    const Ctx = window.AudioContext || (window as S).webkitAudioContext;
    if (!Ctx) return null;
    diceAudioCtx = diceAudioCtx ?? new Ctx();
    return diceAudioCtx;
  } catch { return null; }
}
// Causa do silêncio no reteste oficial 1u: o destravamento rodava
// em TODO toque sobre o MESMO elemento reutilizado dos dados. Ele
// começava um play() mudo no pointerdown; quando a rolagem chegava
// logo depois e mandava tocar de verdade nesse elemento, a
// promessa antiga do destravamento resolvia em seguida e pausava
// o barulho recém-começado. A narração era ouvida porque cada
// fala usa um elemento novo. Correção: destravamento uma vez só,
// num elemento descartável que nunca é o dos dados; e cada
// rolagem toca num elemento NOVO, volume máximo, fora da fila.
//
// Reteste oficial 1w (só a 1ª rolagem ouvida; movimento da rodada
// 2 e interrogatórios mudos, narração normal): duas causas juntas.
// (1) O som tocava na CHEGADA do estado, atrás da cena/narração
// que ainda estava na tela, e a trava de 10s por seq impedia
// tocar de novo quando a cena dos dados finalmente abria girando
// — o barulho acontecia fora do momento visual e era engolido.
// (2) O abaixamento da narração só valia para a fala que já
// estava tocando; a fala do resultado, que começa logo depois da
// rolagem, nascia em volume cheio por cima do barulho.
// Correção 1x: a trava virou janela curta (1,5s) — chegada do
// estado e cena visual juntas tocam uma vez; cena visual atrasada
// toca de novo no momento em que os dados giram na tela. A
// narração abaixa durante TODA a janela da rolagem, inclusive
// fala que começa no meio dela. E a reprodução principal virou
// WebAudio com o arquivo decodificado uma vez: cada rolagem cria
// uma fonte nova, que nenhum destravamento, troca de cena, fila
// de narração ou rolagem anterior consegue pausar; o elemento de
// áudio com o mesmo arquivo é a reserva. Na 2a os cliques
// gerados que tocavam junto foram removidos a pedido do Yuri:
// só o efeito da bandeja dele soa, nada por baixo.
let diceUnlocked = false;
let diceUnlocking = false;
let diceBuffer: AudioBuffer | null = null;
let diceBufferPromise: Promise<AudioBuffer | null> | null = null;
let diceGain: GainNode | null = null;
const lastDicePlayBySeq = new Map<number, number>();
export type DiceAudioState = {
  seq: number | null; started: boolean; paused: boolean;
  currentTime: number; duration: number; volume: number;
  muted: boolean; readyState: number; error: string | null;
  fallback: boolean; updatedAt: number;
  method: string; plays: number; ctxState: string;
};
const diceAudioState: DiceAudioState = {
  seq: null, started: false, paused: true, currentTime: 0,
  duration: 0, volume: 1, muted: false, readyState: 0,
  error: null, fallback: false, updatedAt: 0,
  method: "", plays: 0, ctxState: "",
};
export type DicePlayRecord = {
  seq: number | null; at: number; method: string;
  started: boolean; ended: boolean; error: string | null;
  ctxState: string; synth: boolean;
};
const dicePlayHistory: DicePlayRecord[] = [];
function publishDiceAudioState(el: HTMLAudioElement | null, patch: Partial<DiceAudioState> = {}) {
  Object.assign(diceAudioState, patch, {
    paused: el ? el.paused : diceAudioState.paused,
    currentTime: el ? el.currentTime : diceAudioState.currentTime,
    duration: el && Number.isFinite(el.duration) ? el.duration : diceAudioState.duration,
    volume: el ? el.volume : 1,
    muted: el ? el.muted : false,
    readyState: el ? el.readyState : diceAudioState.readyState,
    ctxState: diceAudioCtx?.state ?? "",
    updatedAt: Date.now(),
  });
  try {
    (window as S).__mansaoDiceAudio = diceAudioState;
    (window as S).__mansaoDiceAudioHistory = dicePlayHistory;
  } catch { /* ignore */ }
}
export function getDiceAudioState(): DiceAudioState { return { ...diceAudioState }; }
export function getDicePlayHistory(): DicePlayRecord[] {
  return dicePlayHistory.map((r) => ({ ...r }));
}
function loadDiceBuffer(): Promise<AudioBuffer | null> {
  if (diceBuffer) return Promise.resolve(diceBuffer);
  if (diceBufferPromise) return diceBufferPromise;
  const ctx = diceContext();
  if (!ctx || !diceSound || typeof fetch === "undefined") return Promise.resolve(null);
  diceBufferPromise = fetch(diceSound)
    .then((res) => res.arrayBuffer())
    .then((bytes) => ctx.decodeAudioData(bytes))
    .then((buffer) => { diceBuffer = buffer; return buffer; })
    .catch(() => { diceBufferPromise = null; return null; });
  return diceBufferPromise;
}
export function unlockDiceAudio() {
  const ctx = diceContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
  void loadDiceBuffer();
  if (diceUnlocked || diceUnlocking || !diceSound || typeof Audio === "undefined") return;
  diceUnlocking = true;
  // Elemento descartável, só para o gesto liberar o áudio da
  // página: ele nunca toca uma rolagem e nunca pausa os dados.
  const probe = new Audio(diceSound);
  probe.preload = "auto";
  probe.volume = 0;
  probe.muted = true;
  void probe.play().then(() => {
    diceUnlocked = true;
    try { probe.pause(); probe.removeAttribute("src"); probe.load(); } catch { /* ignore */ }
  }).catch(() => { /* próximo gesto tenta de novo */ })
    .finally(() => { diceUnlocking = false; });
}
function duckNarrationForDice() {
  // Janela do efeito da bandeja: 1 segundo de barulho.
  diceDuckUntil = Date.now() + 1100;
  activeAudios.forEach((audio) => { try { audio.volume = 0.16; } catch { /* ignore */ } });
  setTimeout(() => {
    if (Date.now() >= diceDuckUntil) {
      activeAudios.forEach((audio) => { try { audio.volume = 1; } catch { /* ignore */ } });
    }
  }, 1150);
}
export function playDiceSound(seq?: number) {
  // Janela curta por seq: o aviso do estado e a cena visual da
  // MESMA rolagem chegando juntos tocam uma vez só; se a cena
  // visual abrir atrasada (atrás de cena/narração/intervenção),
  // toca de novo no momento em que os dados giram na tela.
  const now = Date.now();
  if (typeof seq === "number") {
    const last = lastDicePlayBySeq.get(seq) ?? 0;
    if (now - last < 1500) return;
    lastDicePlayBySeq.set(seq, now);
    if (lastDicePlayBySeq.size > 60) {
      const oldest = lastDicePlayBySeq.keys().next().value;
      if (typeof oldest === "number") lastDicePlayBySeq.delete(oldest);
    }
  }
  duckNarrationForDice();
  logPresentationEvent("som-dados", `dados:${seq ?? "sem-seq"}`, "dados", "barulho dos dados");
  const record: DicePlayRecord = {
    seq: seq ?? null, at: now, method: "", started: false,
    ended: false, error: null, ctxState: diceAudioCtx?.state ?? "",
    synth: false,
  };
  dicePlayHistory.push(record);
  if (dicePlayHistory.length > 40) dicePlayHistory.shift();
  // Só o efeito da bandeja do Yuri (2a): nenhum clique gerado
  // junto nem por baixo. record.synth fica sempre false.
  const ctx = diceContext();
  const playBuffer = (buffer: AudioBuffer): boolean => {
    if (!ctx) return false;
    try {
      if (!diceGain) {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.connect(ctx.destination);
        diceGain = ctx.createGain();
        diceGain.gain.value = 1.6;
        diceGain.connect(comp);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(diceGain);
      src.onended = () => {
        record.ended = true;
        publishDiceAudioState(null, { started: true, paused: true });
      };
      const start = () => {
        try {
          src.start();
          record.method = "webaudio-buffer";
          record.started = true;
          record.ctxState = ctx.state;
          publishDiceAudioState(null, {
            seq: seq ?? null, started: true, paused: false,
            duration: buffer.duration, error: null, fallback: false,
            method: record.method, plays: diceAudioState.plays + 1,
          });
        } catch (err) {
          record.error = String((err as S)?.name ?? err ?? "buffer recusado");
          playDiceElement(seq, record);
        }
      };
      if (ctx.state === "suspended") {
        void ctx.resume().then(start).catch(() => playDiceElement(seq, record));
      } else start();
      return true;
    } catch { return false; }
  };
  if (diceBuffer && playBuffer(diceBuffer)) return;
  // Arquivo ainda decodificando (primeira rolagem): toca pelo
  // elemento agora e deixa o buffer pronto para as próximas.
  void loadDiceBuffer();
  playDiceElement(seq, record);
}
function playDiceElement(seq: number | undefined, record: DicePlayRecord) {
  if (!diceSound || typeof Audio === "undefined") {
    record.method = "sem-audio";
    record.started = true;
    publishDiceAudioState(null, {
      seq: seq ?? null, started: true, fallback: true,
      method: "sem-audio", plays: diceAudioState.plays + 1,
    });
    return;
  }
  try {
    // Elemento NOVO a cada rolagem e ninguém pausa o anterior:
    // rolagem nova pode soar por cima da cauda da antiga, nunca
    // cancela nem é cancelada por ela.
    const el = new Audio(diceSound);
    el.preload = "auto";
    el.volume = 1;
    el.muted = false;
    el.playbackRate = 1;
    record.method = "audio-element";
    publishDiceAudioState(el, {
      seq: seq ?? null, started: false, error: null, fallback: false,
      method: record.method, plays: diceAudioState.plays + 1,
    });
    el.addEventListener("playing", () => {
      record.started = true;
      publishDiceAudioState(el, { started: true, paused: false });
    });
    el.addEventListener("timeupdate", () => {
      if (el.currentTime > 0) record.started = true;
      publishDiceAudioState(el, { started: el.currentTime > 0 });
    });
    el.addEventListener("ended", () => {
      record.ended = true;
      publishDiceAudioState(el, { started: true, paused: true });
    });
    el.addEventListener("error", () => {
      record.error = el.error?.message ?? "erro de áudio";
      publishDiceAudioState(el, { error: record.error, fallback: true });
    });
    void el.play().then(() => {
      record.started = true;
      publishDiceAudioState(el, { started: true, paused: false });
    }).catch((err: S) => {
      record.error = String(err?.name ?? err ?? "play recusado");
      publishDiceAudioState(el, { error: record.error, fallback: true });
    });
  } catch {
    record.error = "exceção ao tocar";
    publishDiceAudioState(null, {
      seq: seq ?? null, error: record.error, fallback: true, method: "sem-audio",
    });
  }
}


// ------------------------------------------------------------------
// Vozes faladas: o NARRADOR (voz grossa, calma) e a voz ALEGRE
// das boas-vindas, só de reserva quando o arquivo gravado não
// toca. Mesma fila única: uma fala de cada vez, frase por
// frase, legenda acompanhando.
export function eventSpeechSupported(): boolean {
  return typeof window !== "undefined"
    && "speechSynthesis" in window
    && typeof SpeechSynthesisUtterance !== "undefined";
}

const MALE_VOICE_HINTS = [
  "daniel", "felipe", "ricardo", "antonio", "antônio", "carlos",
  "paulo", "marcos", "lucas", "rafael", "thiago", "bruno", "diego",
  "male", "masculin", "homem",
];
const FEMALE_VOICE_HINTS = [
  "maria", "ana", "francisca", "camila", "fernanda", "juliana",
  "luciana", "patricia", "patrícia", "female", "feminin", "mulher",
  "google português do brasil",
];
function pickVoice(kind: "narrador" | "alegre"): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    const pt = voices.filter((v) => /^pt([-_]|$)/i.test(v.lang));
    const pool = pt.length ? pt : voices;
    if (!pool.length) return null;
    const nameOf = (v: SpeechSynthesisVoice) => v.name.toLowerCase();
    if (kind === "alegre") {
      return pool.find((v) => FEMALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
        ?? pool[0] ?? null;
    }
    return pool.find((v) => MALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
      ?? pool.find((v) => !FEMALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
      ?? pool[0]
      ?? null;
  } catch { return null; }
}

let speechGeneration = 0;
export function stopEventSpeech() {
  speechGeneration += 1;
  if (!eventSpeechSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

export function splitPhrases(text: string): string[] {
  // Frase longa demais estourava a legenda do Evento (reteste
  // 31/12: legenda truncada). Além do ponto final, quebra nas
  // vírgulas/ponto e vírgula e, se ainda passar de ~95 letras,
  // nos espaços — legenda e voz andam em pedaços que cabem.
  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= 95) { out.push(sentence); continue; }
    const parts = sentence.split(/(?<=[,;:])\s+/).map((p) => p.trim()).filter(Boolean);
    let buf = "";
    for (const part of parts) {
      if (part.length > 95) {
        if (buf) { out.push(buf); buf = ""; }
        let rest = part;
        while (rest.length > 95) {
          const cut = rest.lastIndexOf(" ", 95);
          const at = cut > 40 ? cut : 95;
          out.push(rest.slice(0, at).trim());
          rest = rest.slice(at).trim();
        }
        if (rest) buf = rest;
      } else if (!buf) buf = part;
      else if ((buf + " " + part).length <= 95) buf += " " + part;
      else { out.push(buf); buf = part; }
    }
    if (buf) out.push(buf);
  }
  return out;
}

function speakPhrases(
  phrases: string[],
  kind: "narrador" | "alegre",
  ctl: PresentationControl,
  hooks?: NarrationHooks,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!phrases.length || ctl.muted || ctl.skipped) { resolve(false); return; }
    const speechGen = speechGeneration;
    let i = 0;
    let started = false;
    let settled = false;
    let retried = false;
    const settle = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const stopNow = () => {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
      settle(false);
    };
    ctl.onCancel(stopNow);
    ctl.onMute(stopNow);
    ctl.onPause(() => { try { window.speechSynthesis.pause(); } catch { /* ignore */ } });
    ctl.onResume(() => { try { window.speechSynthesis.resume(); } catch { /* ignore */ } });
    const next = () => {
      if (settled) return;
      if (ctl.skipped || ctl.muted || speechGen !== speechGeneration) { settle(false); return; }
      if (i >= phrases.length) { hooks?.onEnd?.(); settle(true); return; }
      const phraseIndex = i;
      const phrase = phrases[i] as string;
      const utter = new SpeechSynthesisUtterance(phrase);
      const voice = pickVoice(kind);
      utter.lang = voice?.lang || "pt-BR";
      if (voice) utter.voice = voice;
      // Narrador: voz grossa e pausada. Alegre: leve e animada.
      utter.rate = kind === "narrador" ? 0.92 : 1.0;
      utter.pitch = kind === "narrador" ? 0.72 : 1.3;
      utter.volume = narrationVolumeNow();
      utter.onstart = () => {
        if (!started) { started = true; hooks?.onStart?.(); }
        // Vigia da frase: passou do tempo dela + 4s sem terminar,
        // cancela e segue — nunca trava esperando o narrador.
        void ctl.sleep(expectedSpeechMs(phrase) + 4000).then(() => {
          if (settled || ctl.skipped || i !== phraseIndex) return;
          try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
          i += 1; next();
        });
      };
      utter.onend = () => { i += 1; next(); };
      utter.onerror = (e) => {
        if (!started && e.error !== "interrupted" && e.error !== "canceled") {
          settle(false);
          return;
        }
        if (i === phraseIndex) { i += 1; next(); }
      };
      hooks?.onPhrase?.(i, phrase, phrases.length);
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utter);
      } catch { settle(false); return; }
      // Se a voz não começar em 2,5s, cancela e tenta UMA vez
      // de novo; se ainda assim não sair, desiste avisando.
      void ctl.sleep(2500).then(() => {
        if (settled || started || ctl.skipped) return;
        try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
        if (!retried) { retried = true; next(); }
        else settle(false);
      });
    };
    next();
  });
}

export function speakNarration(
  text: string,
  kind: "narrador" | "alegre" = "narrador",
  hooks?: NarrationHooks,
): boolean {
  if (!eventSpeechSupported() || !text.trim() || narrationMuted) return false;
  const phrases = splitPhrases(text);
  if (!phrases.length) return false;
  void enqueuePresentation({
    key: hooks?.key ?? uniqueKey("narracao"),
    label: hooks?.label ?? "narração",
    kind: hooks?.kind ?? "fala",
    expectedMs: expectedSpeechMs(text),
    priority: hooks?.priority,
    run: (ctl) => speakPhrases(phrases, kind, ctl, hooks),
  });
  return true;
}

// Carta de Evento lida pelo narrador (reserva; o normal é a
// voz gravada dentro da etapa do Evento).
export function speakEventCard(text: string, hooks?: NarrationHooks): boolean {
  return speakNarration(text, "narrador", hooks);
}

// Boas-vindas: voz alegre "Seja bem-vindo a Mistério da
// Mansão!", depois o narrador de voz grossa explica o
// mecanismo e chama para criar mesa. Uma etapa só da fila — a
// segunda voz só entra quando a primeira termina.
export const WELCOME_LINES = [
  "Seja bem-vindo a Mistério da Mansão!",
  "Eu sou o narrador. Aqui, um de vocês é o Assassino, um é o Detetive, e todos escondem segredos.",
  "Vocês andam pela mansão, acham provas, usam cartas de Ação e de Resposta, são interrogados pelo Detetive e, no final, votam em quem vai preso.",
  "Chame seus amigos e jogue esse RPG incrível. Comece clicando em criar mesa.",
];
const WELCOME_CLIPS: SceneClipKey[] = [
  "boasVindasAlegre", "boasVindasNarrador1", "boasVindasNarrador2", "boasVindasNarrador3",
];
export function speakWelcome(hooks?: NarrationHooks): boolean {
  const hasClips = WELCOME_CLIPS.every((k) => !!audioClips[k]);
  if ((!hasClips && !eventSpeechSupported()) || narrationMuted) return false;
  void enqueuePresentation({
    key: hooks?.key ?? uniqueKey("boas-vindas"),
    label: "boas-vindas",
    kind: "abertura",
    expectedMs: 32000,
    run: async (ctl) => {
      if (hasClips) {
        let started = false;
        for (let i = 0; i < WELCOME_CLIPS.length; i++) {
          if (ctl.skipped || ctl.muted) break;
          hooks?.onPhrase?.(i, WELCOME_LINES[i] as string, WELCOME_LINES.length);
          const ok = await playAudioSrc(audioClips[WELCOME_CLIPS[i] as SceneClipKey], ctl, {
            onStart: () => { if (!started) { started = true; hooks?.onStart?.(); } },
          });
          if (!ok && !started) break; // bloqueou logo de cara: tenta a voz
          if (!ok) { hooks?.onEnd?.(); return false; }
        }
        if (started) { hooks?.onEnd?.(); return true; }
      }
      if (!eventSpeechSupported() || ctl.skipped || ctl.muted) { hooks?.onEnd?.(); return false; }
      const okAlegre = await speakPhrases(
        [WELCOME_LINES[0] as string], "alegre", ctl,
        {
          onStart: hooks?.onStart,
          onPhrase: (i, phrase) => hooks?.onPhrase?.(i, phrase, WELCOME_LINES.length),
        },
      );
      if (ctl.skipped || ctl.muted) { hooks?.onEnd?.(); return false; }
      const okNarrador = await speakPhrases(
        WELCOME_LINES.slice(1),
        "narrador", ctl,
        {
          onPhrase: (i, phrase) => hooks?.onPhrase?.(i + 1, phrase, WELCOME_LINES.length),
        },
      );
      hooks?.onEnd?.();
      return okAlegre && okNarrador;
    },
  });
  return true;
}

// Apertou INTERVIR (Yuri): o Detetive anuncia "Alguém está
// intervindo!" e o jogo para. A frase do personagem é uma das
// CINCO frases universais, sorteada conforme a carta usada e a
// história (motor do jogo) — falada com a voz da personalidade.
export const INTERVENTION_PHRASES = [
  "Eu protesto! Olhem bem para essa pessoa: essa história não fecha.",
  "Eu protesto! Não vou deixar o meu nome cair nesta mesa.",
  "Eu protesto! Chega de conversa: agora a cena muda.",
  "Eu protesto! Antes que a cena feche, eu mudo o rumo dela.",
  "Eu protesto! Tem prova nesta história que ninguém está vendo.",
];
export const PERSONALITY_VOICES: Record<string, { pitch: number; rate: number; female: boolean }> = {
  "A Viúva Elegante": { pitch: 1.05, rate: 0.9, female: true },
  "O Mordomo Fiel": { pitch: 0.85, rate: 0.92, female: false },
  "A Jornalista Curiosa": { pitch: 1.25, rate: 1.05, female: true },
  "O Médico da Família": { pitch: 0.8, rate: 0.9, female: false },
  "O Herdeiro Arrogante": { pitch: 0.95, rate: 1.0, female: false },
  "A Governanta Silenciosa": { pitch: 0.95, rate: 0.85, female: true },
  "O Padre Visitante": { pitch: 0.75, rate: 0.88, female: false },
  "A Atriz Famosa": { pitch: 1.35, rate: 1.02, female: true },
  "A Herdeira Rebelde": { pitch: 1.2, rate: 1.05, female: true },
  "O Sobrinho Ambicioso": { pitch: 1.0, rate: 1.02, female: false },
  "O Detetive": { pitch: 0.7, rate: 0.9, female: false },
  "A Detetive": { pitch: 0.85, rate: 0.9, female: true },
};

// Apertou o botão: anúncio do Detetive como etapa PRIORITÁRIA
// (a fila principal já foi pausada por quem chamou).
export function speakIntervention(
  _personality?: string | null | undefined,
  hooks?: NarrationHooks,
): boolean {
  const clip = audioClips.alguemIntervindo;
  if ((!clip && !eventSpeechSupported()) || narrationMuted) return false;
  void enqueuePresentation({
    key: hooks?.key ?? uniqueKey("intervencao-anuncio"),
    label: "alguém está intervindo",
    kind: "intervencao",
    expectedMs: 6000,
    priority: true,
    run: async (ctl) => {
      if (clip) {
        const ok = await playAudioSrc(clip, ctl, { onStart: hooks?.onStart });
        if (ok || ctl.skipped || ctl.muted) { hooks?.onEnd?.(); return ok; }
      }
      if (!eventSpeechSupported()) { hooks?.onEnd?.(); return false; }
      const ok = await speakPhrases(["Alguém está intervindo!"], "narrador", ctl,
        { onStart: hooks?.onStart });
      hooks?.onEnd?.();
      return ok;
    },
  });
  return true;
}

// Colocou a carta: o personagem fala a frase universal daquela
// carta/história com a voz da personalidade dele. Vale também
// para o "Prefiro ficar em silêncio." de quem foi silenciado.
const CHARACTER_PHRASE_KEYS: Record<string, string> = {
  [INTERVENTION_PHRASES[0] as string]: "intervencao-0",
  [INTERVENTION_PHRASES[1] as string]: "intervencao-1",
  [INTERVENTION_PHRASES[2] as string]: "intervencao-2",
  [INTERVENTION_PHRASES[3] as string]: "intervencao-3",
  [INTERVENTION_PHRASES[4] as string]: "intervencao-4",
  "Prefiro ficar em silêncio.": "silencio",
  "Mais uma noite tranquila nesta mansão. Ninguém viu nada.": "final-escapou",
  "Não era para terminar assim. Eu quase consegui.": "final-preso",
  "Prenderam a pessoa errada. Eu vou embora sem olhar para trás.": "final-inocente-preso",
};
export function characterVoiceKind(personality: string | null | undefined): "homem" | "mulher" {
  const spec = personality ? PERSONALITY_VOICES[personality] : null;
  if (spec) return spec.female ? "mulher" : "homem";
  return String(personality ?? "").startsWith("A ") ? "mulher" : "homem";
}
function characterPhraseSegments(
  personality: string | null | undefined, phrase: string,
): VoiceSegment[] | null {
  const key = CHARACTER_PHRASE_KEYS[phrase.trim()];
  if (!key) return null;
  return [{ key: `${characterVoiceKind(personality)}-${key}`, text: phrase }];
}
export function speakCharacterPhrase(
  personality: string | null | undefined,
  phrase: string,
  hooks?: NarrationHooks,
): boolean {
  const segments = characterPhraseSegments(personality, phrase);
  if (!segments) return false;
  return playRecordedSequence(segments, hooks);
}
export function speakCharacterPhraseInline(
  personality: string | null | undefined,
  phrase: string,
  ctl: PresentationControl,
  hooks?: NarrationHooks,
): Promise<boolean> {
  const segments = characterPhraseSegments(personality, phrase);
  if (!segments) return Promise.resolve(false);
  return playRecordedSequenceInline(segments, ctl, hooks);
}
function finalCharacterSegments(
  personality: string | null | undefined,
  kind: "escapou" | "preso" | "inocente-preso",
): VoiceSegment[] {
  const text = kind === "escapou"
    ? "Mais uma noite tranquila nesta mansão. Ninguém viu nada."
    : kind === "preso"
      ? "Não era para terminar assim. Eu quase consegui."
      : "Prenderam a pessoa errada. Eu vou embora sem olhar para trás.";
  return [{ key: `${characterVoiceKind(personality)}-final-${kind}`, text }];
}
export function speakFinalCharacter(
  personality: string | null | undefined,
  kind: "escapou" | "preso" | "inocente-preso",
  hooks?: NarrationHooks,
): boolean {
  return playRecordedSequence(finalCharacterSegments(personality, kind), hooks);
}
export function speakFinalCharacterInline(
  personality: string | null | undefined,
  kind: "escapou" | "preso" | "inocente-preso",
  ctl: PresentationControl,
  hooks?: NarrationHooks,
): Promise<boolean> {
  return playRecordedSequenceInline(finalCharacterSegments(personality, kind), ctl, hooks);
}
const DETECTIVE_FINAL_SEGMENTS: VoiceSegment[] = [
  { key: "detetive-historia-final", text: "Agora eu conto como tudo aconteceu." },
];
export function speakDetectiveFinalStory(hooks?: NarrationHooks): boolean {
  return playRecordedSequence(DETECTIVE_FINAL_SEGMENTS, hooks);
}
export function speakDetectiveFinalStoryInline(
  ctl: PresentationControl, hooks?: NarrationHooks,
): Promise<boolean> {
  return playRecordedSequenceInline(DETECTIVE_FINAL_SEGMENTS, ctl, hooks);
}
