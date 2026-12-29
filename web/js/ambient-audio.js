/**
 * Ultra-lightweight procedural Web Audio ambient soundscape (off by default).
 * Synthesizes gentle rain hiss when raining/thunder, or cozy room hum.
 */
export class AmbientSound {
  constructor() {
    this.ctx = null;
    this.gain = null;
    this.filter = null;
    this.enabled = false;
    this.condition = 'clear';
  }

  _ensure() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 2.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.ctx = ctx;
    this.filter = filter;
    this.gain = gain;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.enabled) {
      this._ensure();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.syncCondition(this.condition);
    } else if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
    }
  }

  syncCondition(cond) {
    this.condition = cond || 'clear';
    if (!this.enabled || !this.ctx || !this.gain || !this.filter) return;
    const now = this.ctx.currentTime;
    if (cond === 'rain_heavy' || cond === 'thunder') {
      this.filter.frequency.setTargetAtTime(1100, now, 0.4);
      this.gain.gain.setTargetAtTime(0.055, now, 0.4);
    } else if (cond === 'rain_light') {
      this.filter.frequency.setTargetAtTime(800, now, 0.4);
      this.gain.gain.setTargetAtTime(0.035, now, 0.4);
    } else if (cond === 'wind') {
      this.filter.frequency.setTargetAtTime(420, now, 0.4);
      this.gain.gain.setTargetAtTime(0.03, now, 0.4);
    } else {
      this.filter.frequency.setTargetAtTime(280, now, 0.4);
      this.gain.gain.setTargetAtTime(0.012, now, 0.4);
    }
  }
}
