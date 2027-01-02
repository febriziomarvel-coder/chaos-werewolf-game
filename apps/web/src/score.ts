/**
 * Musik dan efek dibuat langsung dengan Web Audio: tanpa berkas suara, tanpa unduhan, tanpa lisensi pihak ketiga.
 * Kelas ini tidak menyentuh DOM, jadi bisa dirender lewat OfflineAudioContext untuk diperiksa.
 */
export type Mood = 'hall' | 'night' | 'day' | 'tense';
export type Sfx = 'tap' | 'pop' | 'tick' | 'bell' | 'howl' | 'dawn' | 'toll' | 'drum' | 'win' | 'lose';

interface Song { bpm: number; chords: number[][]; wind: number; level: number }
// Nada MIDI; satu akor = satu birama berisi 8 langkah.
const SONGS: Record<Mood, Song> = {
  hall: { bpm: 76, wind: 0.012, level: 0.9, chords: [[50, 57, 62, 65], [48, 55, 60, 64], [50, 57, 62, 65], [45, 57, 60, 64], [53, 57, 60, 65], [48, 55, 60, 64], [46, 58, 62, 65], [45, 57, 61, 64]] },
  night: { bpm: 54, wind: 0.05, level: 0.9, chords: [[38, 57, 62, 65], [46, 58, 62, 65], [43, 55, 58, 62], [45, 57, 62, 64]] },
  day: { bpm: 88, wind: 0.01, level: 0.75, chords: [[53, 60, 65, 69], [48, 60, 64, 67], [55, 58, 62, 67], [46, 58, 62, 65], [53, 60, 65, 69], [50, 57, 62, 65], [55, 58, 62, 67], [48, 60, 64, 67]] },
  tense: { bpm: 104, wind: 0.025, level: 0.9, chords: [[38, 50, 53, 57], [38, 50, 53, 57], [39, 51, 55, 58], [36, 48, 51, 55]] },
};
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Score {
  readonly music: GainNode;
  readonly sfxBus: GainNode;
  private room: ConvolverNode;
  private noise: AudioBuffer;
  private plucks = new Map<number, AudioBuffer>();
  private song: { mood: Mood; bus: GainNode; step: number; at: number; stop(at: number): void } | null = null;

  constructor(private ctx: BaseAudioContext) {
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12; limit.ratio.value = 6;
    limit.connect(ctx.destination);
    this.music = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    this.room = ctx.createConvolver();
    const tail = ctx.createBuffer(2, ctx.sampleRate * 2.2, ctx.sampleRate);
    for (const c of [0, 1]) {
      const d = tail.getChannelData(c);
      for (let i = 0, low = 0; i < d.length; i++) { low += ((Math.random() * 2 - 1) - low) * 0.35; d[i] = low * (1 - i / d.length) ** 3; }
    }
    this.room.buffer = tail;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.room.connect(wet).connect(limit);
    for (const bus of [this.music, this.sfxBus]) { bus.connect(limit); bus.connect(this.room); }
  }

  get mood() { return this.song?.mood ?? null; }

  /** Lagu lama memudar sambil lagu baru masuk. */
  play(mood: Mood) {
    if (this.song?.mood === mood) return;
    const t = this.ctx.currentTime;
    this.song?.stop(t);
    const { level, wind } = SONGS[mood];
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(level, t + 2.5);
    bus.connect(this.music);
    // Angin: derau tersaring yang naik turun pelan.
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const band = this.ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 420; band.Q.value = 0.8;
    const gain = this.ctx.createGain(); gain.gain.value = wind;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.09;
    const depth = this.ctx.createGain(); depth.gain.value = wind * 0.7;
    lfo.connect(depth).connect(gain.gain);
    src.connect(band).connect(gain).connect(bus);
    src.start(t); lfo.start(t);
    this.song = {
      mood, bus, step: 0, at: t + 0.15,
      stop: (at) => {
        bus.gain.cancelScheduledValues(at);
        bus.gain.setTargetAtTime(0, at, 0.6);
        src.stop(at + 4); lfo.stop(at + 4);
        src.onended = () => bus.disconnect();
      },
    };
  }
  halt() { this.song?.stop(this.ctx.currentTime); this.song = null; }

  /** Menjadwalkan nada sampai waktu tertentu; dipanggil berkala. */
  schedule(until: number) {
    const s = this.song;
    if (!s) return;
    const beat = 30 / SONGS[s.mood].bpm; // satu langkah = not seperdelapan
    if (s.at < this.ctx.currentTime) s.at = this.ctx.currentTime + 0.05;
    for (; s.at < until; s.at += beat, s.step++) this.bar(s.mood, s.bus, s.at, s.step, beat);
  }

  private bar(mood: Mood, out: AudioNode, t: number, step: number, beat: number) {
    const { chords } = SONGS[mood];
    const index = Math.floor(step / 8) % chords.length;
    const chord = chords[index]!;
    const s = step % 8;
    const pick = (notes: number[]) => notes[Math.floor(Math.random() * notes.length)]!;
    const upper = chord.slice(1);
    if (s === 0 && mood !== 'day') this.pad(out, t, upper, beat * 8, mood === 'tense' ? 0.028 : 0.034);
    if (mood === 'hall') {
      this.pluck(out, t, [chord[0]!, chord[2]!, chord[3]!, chord[2]!, chord[1]!, chord[3]!, chord[2]!, chord[3]!][s]!, s ? 0.13 : 0.24);
      if (index % 2 && (s === 0 || s === 3 || s === 6)) this.flute(out, t, pick(upper) + 12, beat * 2.6, 0.03);
    } else if (mood === 'night') {
      if (s === 0) this.bass(out, t, chord[0]!, beat * 7, 0.16);
      if ((s === 2 || s === 5) && Math.random() < 0.75) this.chime(out, t, pick(upper) + 24, 0.03);
      if (s === 4) this.pluck(out, t, upper[0]!, 0.12);
      if (s % 4 === 1 && Math.random() < 0.6) this.crickets(out, t + Math.random() * 0.3);
    } else if (mood === 'day') {
      if (s % 4 === 0) this.pluck(out, t, chord[0]! - (s ? 0 : 12), 0.24);
      else if (s !== 1) this.pluck(out, t, upper[(s + index) % 3]!, 0.13);
      if (index % 4 > 1 && s % 3 === 0) this.flute(out, t, pick(upper) + 12, beat * 2.4, 0.026);
      if (s === 5 && Math.random() < 0.5) this.bird(out, t + Math.random() * 0.4);
    } else {
      if (s % 4 === 0) this.thump(out, t, 0.42);
      if (s % 4 === 1) this.thump(out, t, 0.2);
      this.pluck(out, t, chord[s % 2 ? 1 : 0]! + (s === 6 ? 1 : 0), s % 2 ? 0.08 : 0.16);
      if (s === 0) this.bass(out, t, chord[0]!, beat * 7, 0.11);
    }
  }

  // ---------- Instrumen ----------
  private env(out: AudioNode, t: number, peak: number, attack: number, length: number) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    g.connect(out);
    return g;
  }
  private tone(out: AudioNode, t: number, freq: number, length: number, type: OscillatorType = 'sine', detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    o.connect(out); o.start(t); o.stop(t + length + 0.05);
    return o;
  }
  /** Kecapi: senar Karplus-Strong, disimpan per nada. */
  private pluck(out: AudioNode, t: number, midi: number, level: number) {
    let buffer = this.plucks.get(midi);
    if (!buffer) {
      const rate = this.ctx.sampleRate;
      buffer = this.ctx.createBuffer(1, rate * 1.8, rate);
      const d = buffer.getChannelData(0);
      const period = rate / hz(midi) - 0.5;
      const n = Math.floor(period);
      const frac = period - n;
      for (let i = 0, low = 0; i <= n; i++) { low += ((Math.random() * 2 - 1) - low) * 0.5; d[i] = low; }
      // Rata-rata dibuang: senar tidak meredam arus searah, dan itu membuat suara keruh.
      const mean = d.subarray(0, n + 1).reduce((x, y) => x + y, 0) / (n + 1);
      for (let i = 0; i <= n; i++) d[i]! -= mean;
      for (let i = n + 2; i < d.length; i++) {
        const a = d[i - n]! * (1 - frac) + d[i - n - 1]! * frac;
        const b = d[i - n - 1]! * (1 - frac) + d[i - n - 2]! * frac;
        d[i] = (a + b) * 0.4985;
      }
      for (let i = 0, end = d.length; i < 4000; i++) d[end - 1 - i]! *= i / 4000;
      this.plucks.set(midi, buffer);
    }
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const g = this.ctx.createGain(); g.gain.value = level * (0.85 + Math.random() * 0.3);
    src.connect(g).connect(out); src.start(t);
  }
  private pad(out: AudioNode, t: number, notes: number[], length: number, level: number) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 850;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + length * 0.35);
    g.gain.linearRampToValueAtTime(0, t + length * 1.25);
    f.connect(g).connect(out);
    for (const n of notes) for (const d of [-6, 7]) this.tone(f, t, hz(n), length * 1.25, 'sawtooth', d);
  }
  private bass(out: AudioNode, t: number, midi: number, length: number, level: number) {
    const g = this.env(out, t, level, 0.25, length);
    this.tone(g, t, hz(midi), length, 'triangle');
    this.tone(g, t, hz(midi + 12), length, 'sine'); // supaya terdengar di speaker HP yang kecil
  }
  private flute(out: AudioNode, t: number, midi: number, length: number, level: number) {
    const o = this.tone(this.env(out, t, level, 0.09, length), t, hz(midi), length, 'triangle');
    const v = this.ctx.createOscillator(); v.frequency.value = 5;
    const depth = this.ctx.createGain(); depth.gain.value = 9;
    v.connect(depth).connect(o.detune); v.start(t + 0.2); v.stop(t + length);
  }
  private chime(out: AudioNode, t: number, midi: number, level: number, length = 2.4) {
    const g = this.env(out, t, level, 0.005, length);
    this.tone(g, t, hz(midi), length);
    this.tone(this.env(out, t, level * 0.35, 0.005, length * 0.4), t, hz(midi) * 2.76, length * 0.4);
  }
  private thump(out: AudioNode, t: number, level: number) {
    const o = this.tone(this.env(out, t, level, 0.004, 0.32), t, 130, 0.32);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
  }
  private crickets(out: AudioNode, t: number) {
    for (let i = 0; i < 4; i++) this.tone(this.env(out, t + i * 0.055, 0.007, 0.01, 0.045), t + i * 0.055, 4100 + Math.random() * 120, 0.045);
  }
  private bird(out: AudioNode, t: number) {
    const base = 2300 + Math.random() * 900;
    for (let i = 0; i < 2 + Math.random() * 3; i++) {
      const at = t + i * 0.13;
      this.tone(this.env(out, at, 0.012, 0.015, 0.1), at, base * 1.25, 0.1).frequency.exponentialRampToValueAtTime(base, at + 0.09);
    }
  }

  // ---------- Efek ----------
  sfx(name: Sfx, t = this.ctx.currentTime + 0.01) {
    const out = this.sfxBus;
    switch (name) {
      case 'tap': return this.pluck(out, t, 74, 0.7);
      case 'pop': return void this.tone(this.env(out, t, 0.16, 0.005, 0.09), t, 620, 0.09).frequency.exponentialRampToValueAtTime(880, t + 0.07);
      case 'tick': return this.chime(out, t, 84, 0.2, 0.18);
      case 'bell': return this.chime(out, t, 69, 0.3);
      case 'drum': this.thump(out, t, 0.8); return this.thump(out, t + 0.28, 0.8);
      case 'dawn': return [65, 69, 72, 77].forEach((n, i) => this.pluck(out, t + i * 0.13, n, 0.4));
      case 'toll': this.chime(out, t, 50, 0.4, 3.2); return this.chime(out, t + 0.02, 57, 0.15, 2.2);
      case 'win': return [62, 66, 69, 74, 78].forEach((n, i) => { this.pluck(out, t + i * 0.12, n, 0.45); if (i === 4) this.chime(out, t + 0.5, 86, 0.12); });
      case 'lose': return [62, 58, 55, 50].forEach((n, i) => this.pluck(out, t + i * 0.26, n, 0.5));
      case 'howl': {
        const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 1.4;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.3, t + 0.5);
        g.gain.setValueAtTime(0.3, t + 1.5);
        g.gain.linearRampToValueAtTime(0.0001, t + 2.7);
        f.connect(g).connect(out);
        for (const d of [0, 9]) {
          const o = this.tone(f, t, 260, 2.7, 'sawtooth', d);
          o.frequency.exponentialRampToValueAtTime(540, t + 0.7);
          o.frequency.setValueAtTime(540, t + 1.3);
          o.frequency.exponentialRampToValueAtTime(330, t + 2.6);
        }
      }
    }
  }
}
