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
  eventoEmocao: "Evento com emoção",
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
