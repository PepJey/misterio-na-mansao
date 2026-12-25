// Original detective-noir background music, generated live with Web
// Audio inside the game (soft piano/jazz-noir loop, light suspense).
// Nothing is downloaded or embedded from anywhere — every note is
// synthesized here. It sits low under the narration (ducking while the
// narrator speaks), has its own on/off + volume, only starts after a
// player tap (browser rule), and a tension control lifts the mood a
// little at the Event, an arrest and the final vote.

interface Chord { bass: number; notes: number[] }

// A-minor noir progression: Am7 – Dm7 – E7 – Am7 (frequencies in Hz).
const PROGRESSION: Chord[] = [
  { bass: 55.0, notes: [220.0, 261.63, 329.63, 392.0] },   // Am7
  { bass: 73.42, notes: [293.66, 349.23, 440.0, 523.25] }, // Dm7
  { bass: 82.41, notes: [329.63, 415.3, 493.88, 587.33] }, // E7
  { bass: 55.0, notes: [220.0, 261.63, 329.63, 392.0] },   // Am7
];
// Sparse, melancholic melody fragments (A harmonic minor colour).
const MELODY: Array<Array<[number, number]>> = [
  [[659.25, 0], [587.33, 1.5], [523.25, 3]],
  [[587.33, 0], [523.25, 2]],
  [[493.88, 0], [415.3, 1.5], [329.63, 3]],
  [[440.0, 0], [659.25, 2.5]],
];

const BEAT = 60 / 72; // 72 bpm, unhurried board-game night
const BAR_BEATS = 4;

class NoirMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private padGain: GainNode | null = null;
  private timer: number | null = null;
  private nextBarTime = 0;
  private bar = 0;
  private volume = 0.35;
  private tension = 0.25;
  private ducked = false;
  playing = false;

  private ensureCtx(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      // A gentle echo gives the piano its smoky-room tail.
      const delay = this.ctx.createDelay(1);
      delay.delayTime.value = BEAT * 0.75;
      const feedback = this.ctx.createGain();
      feedback.gain.value = 0.28;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.22;
      this.master.connect(comp);
      this.master.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(comp);
      this.padGain = this.ctx.createGain();
      this.padGain.gain.value = 0;
      const padFilter = this.ctx.createBiquadFilter();
      padFilter.type = "lowpass";
      padFilter.frequency.value = 520;
      this.padGain.connect(padFilter);
      padFilter.connect(this.master);
    }
    return this.ctx;
  }

  private targetGain(): number {
    // Kept low under conversation and narration; ducked further while
    // the narrator is speaking.
    return this.volume * 0.5 * (this.ducked ? 0.35 : 1);
  }

  private applyGain() {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(this.playing ? this.targetGain() : 0, this.ctx.currentTime, 0.4);
    if (this.padGain) {
      this.padGain.gain.setTargetAtTime(this.playing ? this.tension * 0.05 : 0, this.ctx.currentTime, 1.2);
    }
  }

  start() {
    const ctx = this.ensureCtx();
    if (!ctx || this.playing) return;
    void ctx.resume();
    this.playing = true;
    this.bar = 0;
    this.nextBarTime = ctx.currentTime + 0.15;
    this.applyGain();
    const tick = () => {
      if (!this.playing || !this.ctx) return;
      while (this.nextBarTime < this.ctx.currentTime + 1.6) {
        this.scheduleBar(this.bar, this.nextBarTime);
        this.nextBarTime += BEAT * BAR_BEATS;
        this.bar += 1;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 400);
  }

  stop() {
    this.playing = false;
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    this.applyGain();
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyGain();
  }

  setTension(t: number) {
    this.tension = Math.max(0, Math.min(1, t));
    this.applyGain();
  }

  setDucked(ducked: boolean) {
    this.ducked = ducked;
    this.applyGain();
  }

  private piano(freq: number, at: number, gain: number, decay = 2.6) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(gain, at + 0.012);
    out.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2400;
    out.connect(filter);
    filter.connect(this.master);
    for (const [mult, level] of [[1, 1], [2, 0.35], [3, 0.12]] as const) {
      const osc = ctx.createOscillator();
      osc.type = mult === 1 ? "triangle" : "sine";
      osc.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(out);
      osc.start(at);
      osc.stop(at + decay + 0.1);
    }
  }

  private bass(freq: number, at: number, gain: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, at + BEAT * 1.8);
    osc.connect(g);
    g.connect(this.master);
    osc.start(at);
    osc.stop(at + BEAT * 2);
  }

  private pad(freq: number, at: number, dur: number) {
    if (!this.ctx || !this.padGain) return;
    const ctx = this.ctx;
    for (const detune of [-6, 5]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.5, at + dur * 0.3);
      g.gain.linearRampToValueAtTime(0, at + dur);
      osc.connect(g);
      g.connect(this.padGain);
      osc.start(at);
      osc.stop(at + dur + 0.1);
    }
  }

  private scheduleBar(bar: number, at: number) {
    const chord = PROGRESSION[bar % PROGRESSION.length] ?? PROGRESSION[0]!;
    const barDur = BEAT * BAR_BEATS;
    // Walking-ish bass: root, fifth, root, approach — quiet.
    const bassGain = 0.16 + this.tension * 0.05;
    this.bass(chord.bass, at, bassGain);
    this.bass(chord.bass * 1.5, at + BEAT * 1.5, bassGain * 0.8);
    this.bass(chord.bass * 2, at + BEAT * 2.5, bassGain * 0.7);
    this.bass(chord.bass * 1.189, at + BEAT * 3.5, bassGain * 0.6);
    // Piano comping: soft chord tones on off-beats, sparse.
    chord.notes.forEach((freq, i) => {
      this.piano(freq, at + BEAT * (0.5 + i * 0.02), 0.055, 3.2);
      if (i % 2 === 0) this.piano(freq, at + BEAT * 2.5 + i * 0.02, 0.04, 2.8);
    });
    // A few melody notes, denser as tension rises.
    const fragment = MELODY[bar % MELODY.length] ?? [];
    for (const [freq, beat] of fragment) {
      if (this.tension < 0.4 && beat > 2) continue;
      this.piano(freq, at + BEAT * beat, 0.085, 3.4);
    }
    // Tension pad under everything (gain follows setTension).
    for (const freq of chord.notes.slice(0, 3)) this.pad(freq / 2, at, barDur);
  }
}

export const noirMusic = new NoirMusic();

let speakingCount = 0;
/** Duck the music while the narrator speaks; restore afterwards. */
export function duckMusicForSpeech(active: boolean) {
  speakingCount = Math.max(0, speakingCount + (active ? 1 : -1));
  noirMusic.setDucked(speakingCount > 0);
}

/** Speech was cancelled: forget any phrases still counted as speaking. */
export function resetSpeechDuck() {
  speakingCount = 0;
  noirMusic.setDucked(false);
}
