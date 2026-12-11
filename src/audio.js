/* Procedural audio: no files, tiny download, instant mute.
   A synthwave loop (bass / pad / arp / drums) plus arcade SFX. */

const MINOR = [0, 2, 3, 5, 7, 8, 10];

function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.musicOn = false;
    this.bpm = 100;
    this.sector = 1;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.noiseBuf = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.ducked = false;
    this.hyper = false;
    this.musicLevel = 0.9;   // target level of the music bus (title uses a quieter one)
    this.volume = 0.62;   // master volume (0..1), persisted by the settings screen
    this._lastCoin = 0;
  }

  ensure() {
    if (this.ready) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      comp.connect(this.master);

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.9;
      this.musicBus.connect(comp);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 1.0;
      this.sfxBus.connect(comp);

      // shared noise buffer
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      this.ready = true;
      return true;
    } catch (e) {
      this.ready = false;
      return false;
    }
  }

  unlock() {
    if (!this.ensure()) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = !!m;
    this.applyGain();
  }

  /** Master volume 0..1: the settings slider calls this, the value is saved by the game. */
  setVolume(v) {
    const n = Math.max(0, Math.min(1, Number(v)));
    this.volume = Number.isFinite(n) ? n : 0.62;
    this.applyGain();
  }

  applyGain() {
    if (!this.master) return;
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.03);
  }

  /** Ads / tab-hidden / pause: keep state, just silence (or restore the level). */
  duck(on) {
    if (!this.ready) return;
    this.ducked = !!on;
    this.setMusicGain(on ? 0.0001 : this.musicLevel);
  }

  setMusicGain(v) {
    if (!this.ready || !this.musicBus) return;
    const g = this.musicBus.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(v, now, 0.08);
  }

  /** Music bus level while not ducked: 0.9 in a run, ~0.3 on the title. */
  setMusicLevel(v) {
    const n = Math.max(0.0001, Math.min(1, Number(v)));
    this.musicLevel = Number.isFinite(n) ? n : 0.9;
    if (!this.ducked) this.setMusicGain(this.musicLevel);
  }

  setSector(sector) {
    this.sector = Math.max(1, sector | 0);
    this.bpm = Math.min(this.hyper ? 168 : 148, 104 + (this.sector - 1) * 5 + (this.hyper ? 18 : 0));
  }

  /** Hyper circuit: lift the tempo for the bonus window. */
  setHyper(on) {
    this.hyper = !!on;
    this.setSector(this.sector);
  }

  /* ---------------- music ---------------- */
  startMusic(level) {
    if (typeof level === "number") this.musicLevel = Math.max(0.0001, Math.min(1, level));
    if (!this.ensure()) return;
    this.unlock();
    // Starting music always clears a leftover duck: a pause that ended in
    // "quit" (or an interrupted ad) used to leave the bus at 0.0001 forever.
    this.ducked = false;
    this.setMusicGain(this.musicLevel);
    if (this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.schedule(), 60);
    this.schedule();
  }

  stopMusic() {
    this.musicOn = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  schedule() {
    if (!this.musicOn || !this.ready) return;
    const stepDur = 60 / this.bpm / 4; // 16th note
    const horizon = this.ctx.currentTime + 0.28;
    let guard = 0;
    while (this.nextTime < horizon && guard++ < 64) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  playStep(step, t, dur) {
    const bar = Math.floor(step / 16) % 4;
    const pos = step % 16;
    // Am - F - C - G
    const roots = [45, 41, 48, 43];
    const chords = [
      [57, 60, 64], [53, 57, 60], [48, 52, 55], [43, 47, 50],
    ];
    const root = roots[bar];
    const chord = chords[bar];
    const s = this.sector;

    // kick
    if (pos % 4 === 0) this.kick(t, 0.85);
    if (s >= 5 && (pos === 6 || pos === 14)) this.kick(t, 0.55);
    // snare
    if (pos === 4 || pos === 12) this.snare(t, 0.16);
    // hats
    if (s >= 2 && pos % 2 === 0) this.hat(t, pos % 4 === 2 ? 0.045 : 0.028);
    if (s >= 4 && pos % 2 === 1) this.hat(t, 0.016);

    // bass: 8ths with octave accents
    if (pos % 2 === 0) {
      const oct = (pos === 6 || pos === 14) ? 12 : 0;
      this.tone({
        freq: mtof(root + oct - 12), t, dur: dur * 1.7,
        type: "sawtooth", gain: 0.15, cutoff: 420, attack: 0.004, release: 0.06,
        bus: this.musicBus,
      });
    }

    // arp: 16ths, quiet, sparkly
    const arpNote = chord[pos % 3] + (pos % 8 >= 4 ? 12 : 0);
    if (pos % 1 === 0) {
      this.tone({
        freq: mtof(arpNote), t: t + 0.002, dur: dur * 0.8,
        type: "square", gain: 0.032, cutoff: 2600 + s * 120, attack: 0.002, release: 0.05,
        bus: this.musicBus,
      });
    }

    // pad at bar start
    if (pos === 0) {
      for (const n of chord) {
        this.tone({
          freq: mtof(n), t, dur: dur * 15.5, type: "sawtooth",
          gain: 0.017, cutoff: 1100, attack: 0.35, release: 0.7,
          bus: this.musicBus, detune: 6,
        });
      }
    }
  }

  /* ---------------- primitives ---------------- */
  tone({ freq, t, dur, type = "sine", gain = 0.1, cutoff = 4000, attack = 0.005, release = 0.08, bus, detune = 0, glideTo = null }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t + dur);
    if (detune) o.detune.value = detune;
    let node = o;
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(cutoff, t);
      f.Q.value = 1.1;
      o.connect(f);
      node = f;
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, dur + release));
    node.connect(g);
    g.connect(bus || this.sfxBus);
    o.start(t);
    o.stop(t + dur + release + 0.05);
  }

  noise({ t, dur, gain = 0.1, type = "highpass", freq = 1200, q = 0.8, bus }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus || this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  kick(t, vel = 1) {
    this.tone({ freq: 130, glideTo: 44, t, dur: 0.16, type: "sine", gain: 0.28 * vel, cutoff: 0, attack: 0.002, release: 0.02, bus: this.musicBus });
  }
  snare(t, vel = 0.5) {
    this.noise({ t, dur: 0.13, gain: 0.09 * vel * 2, type: "bandpass", freq: 1900, q: 0.7, bus: this.musicBus });
    this.tone({ freq: 210, glideTo: 150, t, dur: 0.07, type: "triangle", gain: 0.05 * vel * 2, cutoff: 0, bus: this.musicBus });
  }
  hat(t, gain = 0.03) {
    this.noise({ t, dur: 0.035, gain, type: "highpass", freq: 7200, q: 0.6, bus: this.musicBus });
  }

  /* ---------------- sfx ---------------- */
  sfx(name, opt = {}) {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime + 0.001;
    switch (name) {
      case "lane":
        this.tone({ freq: 460, glideTo: 700, t, dur: 0.07, type: "triangle", gain: 0.07, cutoff: 3200, release: 0.04 });
        break;
      case "dash":
        this.noise({ t, dur: 0.22, gain: 0.12, type: "bandpass", freq: 900, q: 0.5 });
        this.tone({ freq: 320, glideTo: 1150, t, dur: 0.16, type: "sawtooth", gain: 0.07, cutoff: 2400 });
        break;
      case "coin": {
        const now = performance.now();
        const quick = now - this._lastCoin < 70;
        this._lastCoin = now;
        const n = quick ? 1.06 : 1;
        this.tone({ freq: 1180 * n, t, dur: 0.045, type: "square", gain: 0.05, cutoff: 6000, release: 0.02 });
        this.tone({ freq: 1760 * n, t: t + 0.045, dur: 0.07, type: "square", gain: 0.038, cutoff: 6000, release: 0.03 });
        break;
      }
      case "near":
        this.noise({ t, dur: 0.28, gain: 0.1, type: "bandpass", freq: 1500, q: 1.4 });
        this.tone({ freq: 700, glideTo: 1500, t, dur: 0.16, type: "sine", gain: 0.05, cutoff: 4000 });
        break;
      case "shield":
        [0, 0.06, 0.12].forEach((d, i) => this.tone({ freq: mtof(72 + i * 4), t: t + d, dur: 0.22, type: "triangle", gain: 0.06, cutoff: 4200, release: 0.12 }));
        break;
      case "magnet":
        this.tone({ freq: 220, glideTo: 620, t, dur: 0.3, type: "sawtooth", gain: 0.055, cutoff: 1800, release: 0.2 });
        break;
      case "overdrive":
        for (let i = 0; i < 6; i++) this.tone({ freq: mtof(57 + i * 3), t: t + i * 0.05, dur: 0.3, type: "sawtooth", gain: 0.05, cutoff: 3200, release: 0.2 });
        break;
      case "feverBreak":
        this.tone({ freq: 620, glideTo: 120, t, dur: 0.5, type: "sawtooth", gain: 0.06, cutoff: 2200, release: 0.2 });
        break;
      case "crash":
        this.noise({ t, dur: 0.55, gain: 0.3, type: "lowpass", freq: 1400, q: 0.6 });
        this.tone({ freq: 190, glideTo: 40, t, dur: 0.5, type: "sawtooth", gain: 0.16, cutoff: 900, release: 0.2 });
        break;
      case "sector":
        [0, 0.09, 0.18, 0.3].forEach((d, i) => this.tone({ freq: mtof(69 + i * 3), t: t + d, dur: 0.3, type: "triangle", gain: 0.05, cutoff: 5000, release: 0.25 }));
        break;
      case "combo":
        [0, 0.05].forEach((d, i) => this.tone({ freq: mtof(76 + i * 5), t: t + d, dur: 0.09, type: "square", gain: 0.035, cutoff: 7000, release: 0.04 }));
        break;
      case "pause":
        this.tone({ freq: 620, glideTo: 300, t, dur: 0.16, type: "triangle", gain: 0.06, cutoff: 2600, release: 0.08 });
        break;
      case "resume":
        this.tone({ freq: 360, glideTo: 720, t, dur: 0.16, type: "triangle", gain: 0.06, cutoff: 3200, release: 0.08 });
        break;
      case "retry":
        [0, 0.07, 0.14].forEach((d, i) => this.tone({ freq: mtof(64 + i * 5), t: t + d, dur: 0.12, type: "square", gain: 0.045, cutoff: 5200, release: 0.05 }));
        break;
      case "ui":
        this.tone({ freq: 880, t, dur: 0.05, type: "triangle", gain: 0.05, cutoff: 5000, release: 0.03 });
        break;
      case "buy":
        this.tone({ freq: 1320, t, dur: 0.06, type: "square", gain: 0.045, cutoff: 6000 });
        this.tone({ freq: 1760, t: t + 0.07, dur: 0.12, type: "square", gain: 0.04, cutoff: 6000 });
        break;
      case "deny":
        this.tone({ freq: 240, glideTo: 150, t, dur: 0.16, type: "square", gain: 0.05, cutoff: 1200 });
        break;
      default:
        break;
    }
  }
}

export const audio = new AudioEngine();
