import { audioClips } from "./assets";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// Cenas sonoras do jogo (Yuri): os áudios novos com emoção entram
// nas cenas certas, um de cada vez. A fila espera o áudio anterior
// terminar; desligar os áudios corta tudo. As narrações antigas
// saíram do jogo.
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

// Yuri aprovou os áudios com emoção pedindo "um pouco mais rápido":
// tocam acelerados de leve, sem mudar o tom da voz.
export const SCENE_CLIP_RATE = 1.15;

let current: HTMLAudioElement | null = null;
let queue: Promise<boolean> = Promise.resolve(true);
let generation = 0;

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
  const gen = generation;
  const run = async (): Promise<boolean> => {
    if (gen !== generation) return false;
    return await new Promise<boolean>((resolve) => {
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
        // Se os áudios foram desligados enquanto o play começava.
        if (gen !== generation) {
          try { audio.pause(); } catch { /* ignore */ }
          finish(false);
        }
      }).catch(() => finish(false));
    });
  };
  queue = queue.then(run, run);
  return queue;
}

// ------------------------------------------------------------------
// Carta de Evento LIDA em voz alta (Yuri, 29/12: "quando alguém
// puxar uma carta de evento ela deve ser lida — o que o evento está
// acontecendo"). O áudio gravado de Evento era genérico e não dizia
// qual carta saiu; agora o narrador lê a carta de verdade: quem
// puxou, o nome, o efeito e o resultado. Voz em português do
// aparelho, preferindo voz masculina grave quando existe (tom de
// Detetive), frases curtas em fila, música abaixada por baixo.
// Sem voz no aparelho, quem chama cai no áudio gravado de Evento.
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
function pickEventVoice(): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    const pt = voices.filter((v) => /^pt([-_]|$)/i.test(v.lang));
    const pool = pt.length ? pt : voices;
    if (!pool.length) return null;
    const nameOf = (v: SpeechSynthesisVoice) => v.name.toLowerCase();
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

export function speakEventCard(
  text: string,
  hooks?: { onStart?: () => void; onEnd?: () => void },
): boolean {
  if (!eventSpeechSupported() || !text.trim()) return false;
  stopEventSpeech();
  const gen = speechGeneration;
  // Frases curtas, uma de cada vez: a voz não atropela a carta e
  // cada informação (quem puxou, nome, efeito, resultado) respira.
  const phrases = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!phrases.length) return false;
  let started = false;
  let remaining = phrases.length;
  const finishOne = () => {
    remaining -= 1;
    if (remaining <= 0 && gen === speechGeneration) hooks?.onEnd?.();
  };
  try {
    // Android às vezes deixa a fila pausada depois de trocar de aba.
    window.speechSynthesis.resume();
    const voice = pickEventVoice();
    for (const phrase of phrases) {
      const utter = new SpeechSynthesisUtterance(phrase);
      utter.lang = voice?.lang || "pt-BR";
      if (voice) utter.voice = voice;
      utter.rate = 0.97;
      utter.pitch = 0.82;
      utter.volume = 1;
      utter.onstart = () => {
        if (!started && gen === speechGeneration) {
          started = true;
          hooks?.onStart?.();
        }
      };
      utter.onend = finishOne;
      utter.onerror = finishOne;
      window.speechSynthesis.speak(utter);
    }
    // Vozes podem carregar depois da primeira chamada no Android:
    // pede a lista para a próxima leitura já vir com a voz certa.
    if (!voice) window.speechSynthesis.getVoices();
    return true;
  } catch {
    return false;
  }
}
