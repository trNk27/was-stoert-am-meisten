// All sound is synthesised. While the stream runs, it plays the Blue Danube.
import { rand, clamp } from './util.js';

const N = { C4: -9, D4: -7, E4: -5, Fs4: -3, G4: -2, Gs4: -1, A4: 0, B4: 2, Cs4: -8, D5: 5, Fs5: 9, G5: 10, A5: 12, B5: 14, D6: 17 };
const hz = (n) => 440 * 2 ** (n / 12);
// three beats per bar, "-" holds; capital letter in front is the chord
const TUNE = `D:D4 Fs4 A4|D:A4 - A5|D:A5 - Fs5|D:Fs5 - D4|D:D4 Fs4 A4|D:A4 - A5|A:A5 - G5|A:G5 - Cs4|A:Cs4 E4 B4|A:B4 - B5|A:B5 - G5|A:G5 - Cs4|A:Cs4 E4 B4|A:B4 - B5|D:B5 - Fs5|D:Fs5 - D4|D:D4 Fs4 A4|D:D5 - D6|D:D6 - A5|D:A5 - D4|D:D4 Fs4 A4|D:D5 - D6|G:D6 - B5|G:B5 - E4|G:E4 G4 B4|G:B4 - Gs4|D:A4 - Fs5|D:Fs5 - D4|A:Fs4 - E4|A:B4 - A4|D:D4 - -|D:- - D4`
  .split('|').flatMap((bar) => { const [c, notes] = bar.split(':'); return notes.split(' ').map((n, i) => ({ c, n, beat: i })); });
const CHORD = { D: [-19, [-3, 0, 5]], A: [-24, [-5, -2, 4]], G: [-26, [-2, 2, 5]] };
const BEAT = 0.285;

export class Sound {
  constructor() {
    this.muted = false;
    try { this.muted = localStorage.getItem('stoert.mute') === '1'; } catch { /* private mode */ }
    this.beat = 0; this.next = 0; this.nearV = 0;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => {
      const s = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; flt.type = type; flt.frequency.value = f; flt.Q.value = q; g.gain.value = 0;
      s.connect(flt).connect(g).connect(this.master); s.start();
      return { flt, g };
    };
    this.stream = loop('bandpass', 2400, 0.9);
    this.road = loop('lowpass', 420, 0.5);
    this.crickets();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('stoert.mute', m ? '1' : '0'); } catch { /* private mode */ }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  tone(f, dur, { type = 'triangle', vol = 0.2, at = 0, to, attack = 0.008 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  hiss(dur, f, vol = 0.3, at = 0, to, q = 1) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    flt.type = 'bandpass'; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t);
    if (to) flt.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(flt).connect(g).connect(this.master);
    s.start(t, rand(1)); s.stop(t + dur);
  }

  /** A little formant voice: "aaah", "oh!" */
  voice(f0, f1, dur, formants, vol = 0.5) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), vib = c.createOscillator(), vg = c.createGain(), out = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * 1.12, t + dur * 0.15);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    vib.frequency.value = 5.5; vg.gain.value = 4;
    vib.connect(vg).connect(o.frequency);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(vol, t + 0.05);
    out.gain.setValueAtTime(vol, t + dur * 0.6);
    out.gain.exponentialRampToValueAtTime(0.001, t + dur);
    for (const [f, a] of formants) {
      const b = c.createBiquadFilter(), g = c.createGain();
      b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 7; g.gain.value = a;
      o.connect(b).connect(g).connect(out);
    }
    out.connect(this.master);
    o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
  }

  crickets() {
    setInterval(() => {
      if (!this.ctx || document.hidden || this.ctx.state !== 'running' || Math.random() > 0.6) return;
      const f = rand(4100, 4700);
      for (let i = 0; i < 3; i++) this.tone(f, 0.035, { type: 'sine', vol: 0.014, at: i * 0.055 });
    }, 420);
  }

  /** Called every frame. near: 0..1 proximity of the closest vehicle. */
  update(peeing, power, near) {
    const c = this.ctx;
    if (!c) return;
    this.stream.g.gain.setTargetAtTime(peeing ? 0.1 + power * 0.06 : 0, c.currentTime, 0.03);
    this.stream.flt.frequency.setTargetAtTime(1700 + power * 1600 + Math.sin(c.currentTime * 9) * 250, c.currentTime, 0.05);
    this.nearV += (clamp(near) - this.nearV) * 0.12;
    this.road.g.gain.setTargetAtTime(this.nearV * 0.34, c.currentTime, 0.05);
    this.road.flt.frequency.setTargetAtTime(180 + this.nearV * 420, c.currentTime, 0.05);
    if (!peeing) { this.next = 0; return; }
    if (!this.next) {
      this.next = c.currentTime + 0.02;
      this.beat -= TUNE[this.beat % TUNE.length].beat; // pick the waltz up at the last bar line
    }
    while (this.next < c.currentTime + 0.1) {
      const k = TUNE[this.beat % TUNE.length], at = this.next - c.currentTime, [bass, notes] = CHORD[k.c];
      if (k.n !== '-') {
        let hold = 1;
        while (hold < 3 && TUNE[(this.beat + hold) % TUNE.length].n === '-') hold++;
        this.tone(hz(N[k.n]), BEAT * hold * 1.15, { vol: 0.17, at });
        this.tone(hz(N[k.n] + 12), BEAT * hold * 0.7, { type: 'sine', vol: 0.05, at });
      }
      if (!k.beat) this.tone(hz(bass), BEAT * 1.1, { type: 'triangle', vol: 0.26, at });
      else for (const n of notes) this.tone(hz(n), BEAT * 0.45, { type: 'square', vol: 0.018, at });
      this.beat++;
      this.next += BEAT - power * 0.05;
    }
  }

  play(name, a = 0) {
    if (!this.ctx) return;
    switch (name) {
      case 'hop': this.tone(rand(300, 340), 0.09, { to: 560, vol: 0.12, type: 'square' }); break;
      case 'bump': this.tone(150, 0.09, { to: 90, vol: 0.2, type: 'square' }); break;
      case 'level': this.tone(hz(5 + a * 2), 0.18, { vol: 0.16, type: 'square' }); this.tone(hz(12 + a * 2), 0.25, { vol: 0.12, at: 0.05 }); break;
      case 'aah': this.voice(230, 120, 1.1, [[750, 1], [1150, 0.7], [2500, 0.25]], 0.75); [0, 4, 7, 12, 16].forEach((n, i) => this.tone(hz(5 + n), 0.3, { at: i * 0.06, vol: 0.12 })); break;
      case 'done': [0, 7, 12].forEach((n, i) => this.tone(hz(8 + n), 0.2, { at: i * 0.05, vol: 0.12 })); break;
      case 'beer': this.hiss(0.18, 3000, 0.25); [0, 1, 2, 3].forEach((i) => this.tone(170 - i * 8, 0.09, { at: 0.12 + i * 0.1, to: 320, vol: 0.28, type: 'sine' })); break;
      case 'alert': this.tone(880, 0.09, { type: 'square', vol: 0.1 }); this.tone(1175, 0.12, { type: 'square', vol: 0.1, at: 0.07 }); break;
      case 'whistle': this.tone(hz(pickNote(a)), 0.16, { type: 'sine', vol: 0.07, attack: 0.03 }); break;
      case 'caught': this.hiss(0.5, 2600, 0.35, 0, 900, 6); this.voice(330, 210, 0.45, [[450, 1], [850, 0.8], [2500, 0.2]], 0.8);
        for (const at of [0.35, 0.62]) for (const f of [392, 494]) this.tone(f, at > 0.5 ? 0.6 : 0.18, { type: 'sawtooth', vol: 0.13, at }); break;
      case 'honk': for (const f of [392, 494]) this.tone(f, 0.2, { type: 'sawtooth', vol: 0.05 }); break;
      case 'squash': this.hiss(0.22, 500, 0.9, 0, 120); this.tone(900, 0.28, { to: 110, type: 'square', vol: 0.2 }); for (const f of [392, 494]) this.tone(f, 0.5, { type: 'sawtooth', vol: 0.1, at: 0.25 }); break;
      case 'burst': this.hiss(1.1, 900, 0.6, 0, 2600); this.voice(200, 330, 0.9, [[600, 1], [1000, 0.8], [2500, 0.3]], 0.8); break;
      case 'zap': for (let i = 0; i < 9; i++) this.tone(rand(70, 1400), 0.06, { type: 'sawtooth', vol: 0.16, at: i * 0.055 }); break;
      case 'thud': this.tone(120, 0.22, { to: 38, type: 'sine', vol: 0.5 }); this.hiss(0.16, 320, 0.5, 0, 120); break;
      case 'moo': this.voice(140, 105, 1.1, [[280, 1], [620, 0.6]], 0.7); break;
      case 'bell': this.tone(1318, 0.2, { type: 'sine', vol: 0.07 }); break;
      case 'train': for (const f of [311, 370, 466]) this.tone(f, 0.9, { type: 'sawtooth', vol: 0.07, attack: 0.05 }); break;
      case 'outfit': this.hiss(0.22, 900, 0.3, 0, 3800); [0, 4, 7].forEach((n, i) => this.tone(hz([0, 2, 4, 5, 7, 9, 11, 12][a] + n), 0.16, { at: 0.06 + i * 0.05, vol: 0.12 })); break;
      case 'door': this.tone(240, 0.16, { to: 130, type: 'sawtooth', vol: 0.06 }); this.hiss(0.08, 700, 0.3, 0.16); break;
      case 'heli': for (let i = 0; i < 2; i++) this.hiss(0.05, 190, 0.35 * a, i * 0.075); break;
      case 'letter': this.hiss(0.16, 1500, 0.16, 0, 700, 5); this.tone(hz([0, 3, 5, 7, 12, 17][a] - 7), 0.2, { type: 'square', vol: 0.1, at: 0.1 }); break;
    }
  }
}
const pickNote = (i) => [5, 9, 12, 9, 10, 7, 5, 4][i % 8] + 12;
