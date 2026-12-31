const MUTE_KEY = 'cntc_muted';

class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(value) {
    this.muted = Boolean(value);
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  tone(freq, duration, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playJoin() {
    this.tone(523.25, 0.1, 'triangle', 0.08, 0);
    this.tone(659.25, 0.14, 'triangle', 0.08, 0.07);
  }

  playBuzz() {
    this.tone(660, 0.12, 'square', 0.12, 0);
    this.tone(880, 0.24, 'sawtooth', 0.14, 0.08);
  }

  playGo() {
    this.tone(880, 0.1, 'triangle', 0.14, 0);
    this.tone(1174.66, 0.22, 'triangle', 0.15, 0.07);
  }

  playFlip() {
    this.tone(587.33, 0.12, 'triangle', 0.12, 0);
    this.tone(880, 0.22, 'triangle', 0.12, 0.08);
  }

  playCollision() {
    this.tone(440, 0.15, 'sawtooth', 0.09, 0);
    this.tone(330, 0.18, 'sawtooth', 0.09, 0.1);
    this.tone(523.25, 0.22, 'triangle', 0.1, 0.2);
  }

  playMiss() {
    this.tone(180, 0.28, 'sawtooth', 0.1, 0);
    this.tone(135, 0.32, 'sawtooth', 0.08, 0.12);
  }

  playStrike() {
    this.tone(130, 0.38, 'sawtooth', 0.14, 0);
    this.tone(98, 0.45, 'square', 0.09, 0.06);
  }

  playStreak() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this.tone(n, 0.18, 'triangle', 0.11, i * 0.065);
    });
  }

  playSkip() {
    this.tone(440, 0.1, 'triangle', 0.08, 0);
    this.tone(330, 0.12, 'triangle', 0.08, 0.07);
  }

  playTick() {
    this.tone(920, 0.05, 'sine', 0.05, 0);
  }

  playFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, 0.32, 'triangle', 0.12, i * 0.1);
    });
    this.tone(1046.5, 0.65, 'triangle', 0.12, 0.45);
    this.tone(1318.5, 0.65, 'triangle', 0.08, 0.45);
    this.tone(783.99, 0.65, 'triangle', 0.08, 0.45);
  }
}

export const sound = new SoundFX();
