// Procedural Web Audio API sound engine with gear-shift harmonics, surface feedback & drift screech.
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.driftGain = null;
    this.driftFilter = null;
    this.nitroGain = null;
    this.nitroFilter = null;
    this.offroadGain = null;
    this.offroadFilter = null;
    this.windGain = null;
    this.windFilter = null;
    this.started = false;
  }

  unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;
    this.master.connect(this.ctx.destination);

    // Engine dual-oscillator synth
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 2.6;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 65;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 130;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    this.engineOsc1.start();
    this.engineOsc2.start();

    // Shared white noise buffer
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Tire drift screech
    const driftSrc = this.ctx.createBufferSource();
    driftSrc.buffer = noiseBuf;
    driftSrc.loop = true;
    this.driftFilter = this.ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 1400;
    this.driftFilter.Q.value = 3.2;
    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;
    driftSrc.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.master);
    driftSrc.start();

    // Nitro jet whoosh
    const nitroSrc = this.ctx.createBufferSource();
    nitroSrc.buffer = noiseBuf;
    nitroSrc.loop = true;
    this.nitroFilter = this.ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.frequency.value = 500;
    this.nitroFilter.Q.value = 1.2;
    this.nitroGain = this.ctx.createGain();
    this.nitroGain.gain.value = 0;
    nitroSrc.connect(this.nitroFilter);
    this.nitroFilter.connect(this.nitroGain);
    this.nitroGain.connect(this.master);
    nitroSrc.start();

    // Off-road gravel rumble
    const offSrc = this.ctx.createBufferSource();
    offSrc.buffer = noiseBuf;
    offSrc.loop = true;
    this.offroadFilter = this.ctx.createBiquadFilter();
    this.offroadFilter.type = 'lowpass';
    this.offroadFilter.frequency.value = 260;
    this.offroadGain = this.ctx.createGain();
    this.offroadGain.gain.value = 0;
    offSrc.connect(this.offroadFilter);
    this.offroadFilter.connect(this.offroadGain);
    this.offroadGain.connect(this.master);
    offSrc.start();

    // High-speed rushing wind roar
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.7;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start();

    this.started = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateContinuous({ active, speedRatio, drifting, driftIntensity, nitro, offroad }) {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.08);
      this.driftGain.gain.setTargetAtTime(0, t, 0.08);
      this.nitroGain.gain.setTargetAtTime(0, t, 0.08);
      this.offroadGain.gain.setTargetAtTime(0, t, 0.08);
      this.windGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }

    const r = Math.max(0, Math.min(1.4, speedRatio));
    // Simulated 5-gear RPM sawtooth curve for realistic motorsport engine feel
    const gearPos = (r * 4.2) % 1;
    const gearBlend = Math.min(1, r * 1.15);
    const rpm = 0.25 + gearPos * 0.55 + gearBlend * 0.45;
    const baseFreq = 54 + rpm * 138;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, t, 0.04);
    this.engineFilter.frequency.setTargetAtTime(250 + rpm * 920 + (nitro ? 550 : 0), t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.075 + Math.min(0.11, r * 0.09), t, 0.06);

    const screech = drifting ? Math.min(0.12, 0.04 + driftIntensity * 0.09) : 0;
    this.driftGain.gain.setTargetAtTime(screech, t, 0.04);
    this.driftFilter.frequency.setTargetAtTime(1180 + Math.min(700, r * 520), t, 0.05);

    this.nitroGain.gain.setTargetAtTime(nitro ? 0.17 : 0, t, 0.05);
    this.nitroFilter.frequency.setTargetAtTime(nitro ? 640 + r * 360 : 320, t, 0.05);

    this.offroadGain.gain.setTargetAtTime(offroad && r > 0.1 ? Math.min(0.12, r * 0.11) : 0, t, 0.06);

    // Rushing wind swells smoothly above ~35% speed and peaks during Nitro
    const windLvl = Math.max(0, (r - 0.32) * 0.22 + (nitro ? 0.11 : 0));
    this.windGain.gain.setTargetAtTime(Math.min(0.24, windLvl), t, 0.06);
    this.windFilter.frequency.setTargetAtTime(280 + r * 720 + (nitro ? 420 : 0), t, 0.07);
  }

  playTone(freq, duration = 0.14, type = 'sine', volume = 0.18, slideTo = null) {
    if (!this.started || this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + duration);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playClick() {
    this.unlock();
    this.playTone(540, 0.06, 'triangle', 0.1, 720);
  }

  playCountdown(go = false) {
    if (go) {
      this.playTone(880, 0.28, 'sawtooth', 0.18, 1046);
    } else {
      this.playTone(440, 0.14, 'square', 0.12);
    }
  }

  playBoostPad() {
    this.playTone(360, 0.22, 'sawtooth', 0.13, 980);
  }

  playBump(strength = 0.6) {
    const v = Math.min(0.24, 0.06 + strength * 0.16);
    this.playTone(135, 0.12, 'triangle', v, 42);
  }

  playLap(finalLap = false) {
    this.playTone(523.25, 0.12, 'triangle', 0.16);
    setTimeout(() => this.playTone(659.25, 0.12, 'triangle', 0.16), 90);
    setTimeout(() => this.playTone(finalLap ? 1046.5 : 783.99, 0.26, 'triangle', 0.18), 180);
  }

  playFinish(won = false) {
    const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [440, 523.25, 659.25];
    notes.forEach((n, i) => {
      setTimeout(() => this.playTone(n, 0.34, 'triangle', 0.16), i * 100);
    });
  }

  playNearMiss(combo = 1) {
    const base = 620 + Math.min(480, combo * 65);
    this.playTone(base, 0.13, 'sawtooth', 0.11, base * 1.45);
  }

  playConePop() {
    this.playTone(220, 0.08, 'triangle', 0.09, 95);
  }
}

export const sound = new SoundEngine();
