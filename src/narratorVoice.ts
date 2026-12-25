// Narrator voice selection: a deep, calm, serious male narrator in the
// style of Nanami / Dumbledore (style only, not a clone of any dubber).
//
// The bug this fixes: the old selector fell back to voices[0], which on
// Android/Chrome is the female "Google português do Brasil" voice.
// Here a known-female voice is NEVER auto-picked while any male or
// unknown-gender Portuguese voice exists; if the device truly has no
// male pt voice, the available voice is used with the pitch dropped
// hard so it still sounds deep and masculine, and the UI warns about it.

export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

export type VoiceGender = "male" | "female" | "unknown";

const MALE_NAMES = [
  "daniel", "ricardo", "felipe", "carlos", "jorge", "antonio", "paulo",
  "rafael", "thiago", "bruno", "diego", "lucas", "mateus", "fernando",
  "marcelo", "rodrigo", "andre", "eduardo", "gustavo", "leonardo",
  "vinicius", "joaquim", "miguel", "pedro", "joao", "francisco", "manuel",
  "rui", "tomas", "henrique", "caio", "igor", "otavio", "renato", "sergio",
  "fabio", "alexandre", "roberto", "marcos", "duarte", "male", "masculino",
  "masculina", "homem",
];

const FEMALE_NAMES = [
  "maria", "luciana", "camila", "fernanda", "juliana", "ana", "beatriz",
  "carla", "paula", "renata", "sandra", "claudia", "patricia", "aline",
  "bruna", "larissa", "mariana", "vanessa", "tatiane", "joana", "catarina",
  "ines", "vitoria", "francisca", "raquel", "andrea", "female", "feminino",
  "feminina", "mulher",
];

// Whole-name phrases whose gender is known even though no first name
// appears: the default Google/Android Portuguese voices are female.
const FEMALE_PHRASES = [
  "google portugues do brasil",
  "google portugues",
  "portuguese brazil",
  "portugues brasil",
];

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function classifyVoice(voice: VoiceLike): VoiceGender {
  const norm = normalize(voice.name);
  // Whole-token matching, so "fernanda" never matches "fernando" and
  // "female" never matches "male". An explicit name wins over the
  // generic phrases below ("Microsoft Daniel - Portuguese (Brazil)"
  // is male even though the bare "Portuguese (Brazil)" voice is not).
  const tokens = new Set(norm.split(" ").filter(Boolean));
  if (FEMALE_NAMES.some((n) => tokens.has(n))) return "female";
  if (MALE_NAMES.some((n) => tokens.has(n))) return "male";
  if (FEMALE_PHRASES.some((p) => norm.includes(p))) return "female";
  return "unknown";
}

export function voiceKey(voice: VoiceLike): string {
  return `${voice.name}|${voice.lang}`;
}

export interface NarratorSelection {
  voice: VoiceLike | null;
  gender: VoiceGender;
  /** true when no male Portuguese voice exists on this device */
  noMalePtVoice: boolean;
  /** true when the pitch must be dropped hard to sound deep/masculine */
  treated: boolean;
  pitch: number;
  rate: number;
}

function styleFor(gender: VoiceGender): { pitch: number; rate: number; treated: boolean } {
  // Grave but HUMAN: a natural narration pace and only a lightly
  // lowered pitch. Dropping the pitch hard turns the voice robotic /
  // monstrous, so prefer the deepest natural male voice with a gentle
  // nudge down over a distorted one.
  if (gender === "male") return { pitch: 0.78, rate: 0.94, treated: false };
  if (gender === "unknown") return { pitch: 0.62, rate: 0.92, treated: true };
  return { pitch: 0.5, rate: 0.9, treated: true };
}

export function selectNarratorVoice(
  voices: VoiceLike[],
  savedKey?: string | null,
): NarratorSelection {
  const isPt = (v: VoiceLike) => v.lang.toLowerCase().replace("_", "-").startsWith("pt");
  const isPtBr = (v: VoiceLike) => v.lang.toLowerCase().replace("_", "-") === "pt-br";
  const hasMalePt = voices.some((v) => isPt(v) && classifyVoice(v) === "male");

  const finish = (voice: VoiceLike | null): NarratorSelection => {
    const gender = voice ? classifyVoice(voice) : "unknown";
    const style = styleFor(gender);
    return {
      voice,
      gender,
      noMalePtVoice: !hasMalePt,
      treated: style.treated,
      pitch: style.pitch,
      rate: style.rate,
    };
  };

  // An explicit choice saved by the player wins (the settings panel
  // labels every voice, and a female pick still gets the deep treatment).
  if (savedKey) {
    const saved = voices.find((v) => voiceKey(v) === savedKey);
    if (saved) return finish(saved);
  }

  // Priority buckets: male pt-BR first, known-female Portuguese only as
  // a last resort. Within a bucket prefer on-device voices, then the
  // device order.
  const buckets: Array<(v: VoiceLike) => boolean> = [
    (v) => isPtBr(v) && classifyVoice(v) === "male",
    (v) => isPt(v) && classifyVoice(v) === "male",
    (v) => isPtBr(v) && classifyVoice(v) === "unknown",
    (v) => isPt(v) && classifyVoice(v) === "unknown",
    (v) => isPtBr(v) && classifyVoice(v) === "female",
    (v) => isPt(v) && classifyVoice(v) === "female",
    (v) => classifyVoice(v) === "male",
    (v) => classifyVoice(v) === "unknown",
    () => true,
  ];
  for (const inBucket of buckets) {
    const candidates = voices.filter(inBucket);
    if (!candidates.length) continue;
    const local = candidates.find((v) => v.localService);
    return finish(local ?? candidates[0] ?? null);
  }
  return finish(null);
}

export const NARRATOR_TEST_PHRASE =
  "Naquela noite, a mansão guardava um segredo... e um de vocês é o assassino.";

// ------------------------------------------------------------------
// Human delivery: an RPG master never reads one giant sentence word by
// word. Long lines are chained as short phrases with suspense pauses,
// and the tone shifts with the moment — suspense at the Event, tension
// at an arrest or the final vote, solemnity for the closing story.

/** Split a narration line into short spoken phrases. */
export function splitNarration(text: string): string[] {
  const sentences = text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const phrases: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= 95) { phrases.push(sentence); continue; }
    // Break a long sentence at its commas/semicolons into breath-sized
    // chunks, keeping the punctuation that carries the pause.
    let chunk = "";
    for (const part of sentence.split(/(?<=[,;:])\s+/)) {
      if (chunk && (chunk.length + part.length) > 80) {
        phrases.push(chunk.trim());
        chunk = part;
      } else {
        chunk = chunk ? `${chunk} ${part}` : part;
      }
    }
    if (chunk.trim()) phrases.push(chunk.trim());
  }
  return phrases.slice(0, 6);
}

export interface Delivery { pitch: number; rate: number }

/** Per-line delivery: base style nudged by the moment being narrated. */
export function deliveryFor(text: string, base: Delivery): Delivery {
  const t = text.toLowerCase();
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  // Solemn: the closing story / end of the case.
  if (/história final|caso encerrado|o detetive venceu|o assassino venceu/.test(t)) {
    return { pitch: clamp(base.pitch - 0.06, 0.3, 1.2), rate: clamp(base.rate - 0.1, 0.7, 1.1) };
  }
  // Tension: arrest, prison, final vote, accusation.
  if (/voz de prisão|preso|prisão|votação final|acusad|culpad/.test(t)) {
    return { pitch: clamp(base.pitch - 0.04, 0.3, 1.2), rate: clamp(base.rate - 0.05, 0.7, 1.1) };
  }
  // Suspense: the Event card turning over, a secret door, a hidden proof.
  if (/evento|porta secreta|prova|pista|segredo/.test(t)) {
    return { pitch: clamp(base.pitch - 0.02, 0.3, 1.2), rate: clamp(base.rate - 0.04, 0.7, 1.1) };
  }
  // A question lifts slightly, like a master looking around the table.
  if (t.trimEnd().endsWith("?")) {
    return { pitch: clamp(base.pitch + 0.05, 0.3, 1.2), rate: base.rate };
  }
  return base;
}
