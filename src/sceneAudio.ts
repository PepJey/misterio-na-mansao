import { audioClips } from "./assets";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// Narração organizada (Yuri, 30/12): UMA fila só para tudo que
// fala — áudios gravados das cenas, narrador lendo o Evento e as
// boas-vindas. Nada sobrepõe nada: cada fala espera a anterior
// terminar, a próxima etapa só entra depois, e os botões da tela
// aparecem/ativam junto com o momento certo da narração.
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
};

// Ritmo pausado (Yuri: estava rápido e confuso): os áudios com
// emoção tocam na velocidade natural, sem acelerar.
export const SCENE_CLIP_RATE = 1;

let current: HTMLAudioElement | null = null;
let queue: Promise<boolean> = Promise.resolve(true);
let generation = 0;

function enqueue(task: (gen: number) => Promise<boolean>): Promise<boolean> {
  const gen = generation;
  const run = async (): Promise<boolean> => {
    if (gen !== generation) return false;
    try { return await task(gen); } catch { return false; }
  };
  queue = queue.then(run, run);
  return queue;
}

export function stopSceneClips() {
  generation += 1;
  if (current) {
    try { current.pause(); current.currentTime = 0; } catch { /* ignore */ }
    current = null;
  }
  queue = Promise.resolve(false);
  stopEventSpeech();
}

export function playSceneClip(
  key: SceneClipKey,
  hooks?: { onStart?: () => void; onEnd?: () => void },
): Promise<boolean> {
  const src = audioClips[key];
  if (!src || typeof Audio === "undefined") return Promise.resolve(false);
  return enqueue(async (gen) => await new Promise<boolean>((resolve) => {
    const audio = new Audio(src);
    current = audio;
    audio.preload = "auto";
    audio.volume = 1;
    audio.playbackRate = SCENE_CLIP_RATE;
    (audio as S).preservesPitch = true;
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (current === audio) current = null;
      hooks?.onEnd?.();
      resolve(ok && gen === generation);
    };
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    hooks?.onStart?.();
    audio.play().then(() => {
      if (gen !== generation) {
        try { audio.pause(); } catch { /* ignore */ }
        finish(false);
      }
    }).catch(() => finish(false));
  }));
}

// ------------------------------------------------------------------
// Vozes faladas: o NARRADOR (voz grossa, calma — lê o Evento e
// conta a história) e a voz ALEGRE das boas-vindas. Mesma fila
// dos áudios gravados: uma fala de cada vez, frase por frase, e
// cada frase avisa a tela (legenda correndo embaixo, sincronizada
// com o que está sendo dito).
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
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export type NarrationHooks = {
  onStart?: () => void;
  onPhrase?: (index: number, phrase: string, total: number) => void;
  onEnd?: () => void;
};

function speakPhrases(
  phrases: string[],
  kind: "narrador" | "alegre",
  gen: number,
  hooks?: NarrationHooks,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!phrases.length) { resolve(false); return; }
    const speechGen = speechGeneration;
    let i = 0;
    let started = false;
    const next = () => {
      if (gen !== generation || speechGen !== speechGeneration) { resolve(false); return; }
      if (i >= phrases.length) { hooks?.onEnd?.(); resolve(true); return; }
      const phrase = phrases[i] as string;
      const utter = new SpeechSynthesisUtterance(phrase);
      const voice = pickVoice(kind);
      utter.lang = voice?.lang || "pt-BR";
      if (voice) utter.voice = voice;
      // Narrador: voz grossa e pausada. Alegre: leve e animada.
      utter.rate = kind === "narrador" ? 0.92 : 1.0;
      utter.pitch = kind === "narrador" ? 0.72 : 1.3;
      utter.volume = 1;
      utter.onstart = () => {
        if (!started) { started = true; hooks?.onStart?.(); }
        hooks?.onPhrase?.(i, phrase, phrases.length);
      };
      utter.onend = () => { i += 1; next(); };
      utter.onerror = () => { i += 1; next(); };
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utter);
      } catch { resolve(false); }
    };
    next();
  });
}

export function speakNarration(
  text: string,
  kind: "narrador" | "alegre" = "narrador",
  hooks?: NarrationHooks,
): boolean {
  if (!eventSpeechSupported() || !text.trim()) return false;
  const phrases = splitPhrases(text);
  if (!phrases.length) return false;
  void enqueue((gen) => speakPhrases(phrases, kind, gen, hooks));
  return true;
}

// Carta de Evento lida pelo narrador (quem puxou, nome, efeito,
// cena e resultado), frase por frase com a legenda acompanhando.
export function speakEventCard(text: string, hooks?: NarrationHooks): boolean {
  return speakNarration(text, "narrador", hooks);
}

// Boas-vindas da tela inicial (Yuri): entrou, voz alegre
// "Seja bem-vindo ao Mistério da Mansão!", depois o narrador de
// voz grossa apresenta o RPG. Uma fala só, na fila — a segunda
// voz só entra quando a primeira termina.
export function speakWelcome(hooks?: NarrationHooks): boolean {
  if (!eventSpeechSupported()) return false;
  void enqueue(async (gen) => {
    const okAlegre = await speakPhrases(
      ["Seja bem-vindo ao Mistério da Mansão!"], "alegre", gen,
      { onStart: hooks?.onStart },
    );
    if (gen !== generation) return false;
    const okNarrador = await speakPhrases(
      [
        "Eu sou o narrador desta história.",
        "Uma mansão, um crime, e um assassino sentado à mesa.",
        "Escreva seu nome, crie a mesa, e que comece a investigação.",
      ],
      "narrador", gen,
    );
    hooks?.onEnd?.();
    return okAlegre && okNarrador;
  });
  return true;
}

// Apertou INTERVIR (Yuri): o Detetive anuncia "Alguém está
// intervindo!" e o personagem protesta com a frase e a VOZ dele —
// uma voz para cada uma das 10 personalidades, tipo casamento:
// "Eu protesto!" no meio do jogo. Na fila única, sem sobrepor.
export const INTERVENE_PHRASES: Record<string, { phrase: string; pitch: number; rate: number; female: boolean }> = {
  "A Viúva Elegante": { phrase: "Um momento. Eu protesto, com toda a elegância.", pitch: 1.05, rate: 0.9, female: true },
  "O Mordomo Fiel": { phrase: "Com licença! Eu protesto, em nome desta casa.", pitch: 0.85, rate: 0.92, female: false },
  "A Jornalista Curiosa": { phrase: "Espera aí! Eu protesto, e isso vai para a matéria!", pitch: 1.25, rate: 1.05, female: true },
  "O Médico da Família": { phrase: "Parem. Eu protesto, e vamos aos fatos.", pitch: 0.8, rate: 0.9, female: false },
  "O Herdeiro Arrogante": { phrase: "Eu protesto! Vocês sabem com quem estão falando?", pitch: 0.95, rate: 1.0, female: false },
  "A Governanta Silenciosa": { phrase: "Eu protesto... e eu vi coisas nesta casa.", pitch: 0.95, rate: 0.85, female: true },
  "O Padre Visitante": { phrase: "Eu protesto, meus filhos. Que a verdade apareça.", pitch: 0.75, rate: 0.88, female: false },
  "A Atriz Famosa": { phrase: "Eu protesto! Queridos, parem a cena: agora é a minha vez!", pitch: 1.35, rate: 1.02, female: true },
  "A Herdeira Rebelde": { phrase: "Eu protesto! Ninguém me cala nesta casa.", pitch: 1.2, rate: 1.05, female: true },
  "O Sobrinho Ambicioso": { phrase: "Eu protesto! Isso muda tudo, inclusive a herança.", pitch: 1.0, rate: 1.02, female: false },
  "O Detetive": { phrase: "Eu protesto. Alguém aqui está mentindo.", pitch: 0.7, rate: 0.9, female: false },
};

export function intervenePhrase(personality: string | null | undefined): string {
  return (personality && INTERVENE_PHRASES[personality]?.phrase)
    || "Eu protesto! Agora é a minha vez.";
}

export function speakIntervention(
  personality: string | null | undefined,
  hooks?: NarrationHooks,
): boolean {
  if (!eventSpeechSupported()) return false;
  const spec = (personality && INTERVENE_PHRASES[personality]) || null;
  void enqueue(async (gen) => {
    // Primeiro o Detetive anuncia, depois o personagem protesta
    // com a voz dele. Uma fala de cada vez, na fila.
    await speakPhrases(["Alguém está intervindo!"], "narrador", gen,
      { onStart: hooks?.onStart });
    if (gen !== generation) return false;
    const phrase = spec?.phrase ?? "Eu protesto! Agora é a minha vez.";
    const ok = await new Promise<boolean>((resolve) => {
      const utter = new SpeechSynthesisUtterance(phrase);
      const voice = pickVoice(spec?.female ? "alegre" : "narrador");
      utter.lang = voice?.lang || "pt-BR";
      if (voice) utter.voice = voice;
      utter.pitch = spec?.pitch ?? 1;
      utter.rate = spec?.rate ?? 0.98;
      utter.volume = 1;
      utter.onend = () => resolve(true);
      utter.onerror = () => resolve(false);
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utter);
      } catch { resolve(false); }
    });
    hooks?.onEnd?.();
    return ok;
  });
  return true;
}
