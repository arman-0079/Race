import type { CarSpec } from './types';

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;
  private profile: CarSpec['soundProfile'] = 'rotary';
  private lastThrottle = false;
  private lastGear = 1;

  public unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.34;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic bus
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 900;
      this.engineFilter.Q.value = 2.4;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.osc1 = this.ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc2 = this.ctx.createOscillator();
      this.osc2.type = 'triangle';
      this.subOsc = this.ctx.createOscillator();
      this.subOsc.type = 'square';

      const osc1Gain = this.ctx.createGain();
      osc1Gain.gain.value = 0.45;
      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.38;
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.14;

      this.osc1.connect(osc1Gain).connect(this.engineFilter);
      this.osc2.connect(osc2Gain).connect(this.engineFilter);
      this.subOsc.connect(subGain).connect(this.engineFilter);

      this.osc1.start();
      this.osc2.start();
      this.subOsc.start();

      // Turbo spool whistle
      this.turboOsc = this.ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 1800;
      this.turboGain = this.ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(this.turboGain).connect(this.masterGain);
      this.turboOsc.start();

      // Shared white/pink noise buffer
      const bufferSize = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.92 * b0 + white * 0.08;
        data[i] = white * 0.65 + b0 * 0.55;
      }

      // Tire screech loop
      const tireNoise = this.ctx.createBufferSource();
      tireNoise.buffer = this.noiseBuffer;
      tireNoise.loop = true;

      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'bandpass';
      this.tireFilter.frequency.value = 1350;
      this.tireFilter.Q.value = 5.5;

      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0;

      tireNoise.connect(this.tireFilter).connect(this.tireGain).connect(this.masterGain);
      tireNoise.start();

      // Speed-reactive wind rush & road rumble procedural noise
      const windNoise = this.ctx.createBufferSource();
      windNoise.buffer = this.noiseBuffer;
      windNoise.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 340;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windNoise.connect(this.windFilter).connect(this.windGain).connect(this.masterGain);
      windNoise.start();

      this.started = true;
      this.setProfile(this.profile);
    } catch {
      // Ignore audio failures cleanly
    }
  }

  public setProfile(profile: CarSpec['soundProfile']) {
    this.profile = profile;
    if (!this.osc1 || !this.osc2) return;
    if (profile === 'rotary') {
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'sawtooth';
    } else if (profile === 'inline6') {
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'triangle';
    } else {
      this.osc1.type = 'square';
      this.osc2.type = 'sawtooth';
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted() {
    return this.muted;
  }

  public update(
    rpmNorm: number,
    throttle: boolean,
    gear: number,
    slipRatio: number,
    speedKmh: number,
    isNitro: boolean,
    active: boolean
  ) {
    if (!this.started || !this.ctx || !this.osc1 || !this.osc2 || !this.subOsc || !this.engineGain || !this.engineFilter || !this.turboOsc || !this.turboGain || !this.tireGain || !this.tireFilter) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.02, now, 0.15);
      this.tireGain.gain.setTargetAtTime(0, now, 0.08);
      this.turboGain.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.12);
      this.osc1.frequency.setTargetAtTime(52, now, 0.12);
      this.osc2.frequency.setTargetAtTime(78, now, 0.12);
      this.subOsc.frequency.setTargetAtTime(26, now, 0.12);
      return;
    }

    const baseFreq =
      this.profile === 'rotary' ? 92 + rpmNorm * 265 :
      this.profile === 'inline6' ? 62 + rpmNorm * 195 :
      74 + rpmNorm * 235;

    const harmonicRatio =
      this.profile === 'rotary' ? 1.5 :
      this.profile === 'inline6' ? 1.333 :
      2.0;

    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.osc2.frequency.setTargetAtTime(baseFreq * harmonicRatio, now, 0.03);
    this.subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);

    const load = throttle || isNitro ? 1.0 : 0.48;
    const engineVol = (0.14 + rpmNorm * 0.24) * load + (isNitro ? 0.08 : 0);
    this.engineGain.gain.setTargetAtTime(engineVol, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(480 + rpmNorm * 1950 + (throttle ? 520 : 0) + (isNitro ? 650 : 0), now, 0.05);

    // Turbo spool
    const boost = Math.max(0, (rpmNorm - 0.32) / 0.68) * (throttle ? 1 : 0.25) + (isNitro ? 0.5 : 0);
    this.turboOsc.frequency.setTargetAtTime(1600 + boost * 2200, now, 0.08);
    this.turboGain.gain.setTargetAtTime(Math.min(0.055, boost * 0.042), now, 0.06);

    // Blow-off flutter / exhaust pop on upshift or throttle lift at high RPM
    if ((this.lastThrottle && !throttle && rpmNorm > 0.6) || (gear > this.lastGear && rpmNorm > 0.55)) {
      this.playBackfire(gear > this.lastGear ? 0.85 : 0.45);
    }
    this.lastThrottle = throttle;
    this.lastGear = gear;

    // Tire screech scaled by slip ratio and speed
    const screech = Math.max(0, Math.min(1, (slipRatio - 0.2) * 1.45)) * Math.min(1, speedKmh / 35);
    this.tireGain.gain.setTargetAtTime(screech * 0.22, now, 0.05);
    this.tireFilter.frequency.setTargetAtTime(1050 + screech * 580 + Math.min(speedKmh, 180) * 1.8, now, 0.06);

    // Speed-reactive wind rush & road rumble noise
    if (this.windGain && this.windFilter) {
      const windNorm = Math.min(1, speedKmh / 210);
      this.windGain.gain.setTargetAtTime(windNorm * 0.095 + (isNitro ? 0.03 : 0), now, 0.08);
      this.windFilter.frequency.setTargetAtTime(220 + windNorm * 1150 + (isNitro ? 450 : 0), now, 0.08);
    }
  }

  public playBackfire(intensity = 0.7) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200 * intensity + 300, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.16);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.2);

    // Subtle turbo stu-tu flutter
    for (let i = 0; i < 3; i++) {
      const fOsc = this.ctx.createOscillator();
      fOsc.type = 'triangle';
      fOsc.frequency.setValueAtTime(980 - i * 140, now + 0.04 + i * 0.07);
      fOsc.frequency.exponentialRampToValueAtTime(520, now + 0.09 + i * 0.07);
      const fg = this.ctx.createGain();
      fg.gain.setValueAtTime(0.045 * (1 - i * 0.25), now + 0.04 + i * 0.07);
      fg.gain.exponentialRampToValueAtTime(0.001, now + 0.1 + i * 0.07);
      fOsc.connect(fg).connect(this.masterGain);
      fOsc.start(now + 0.04 + i * 0.07);
      fOsc.stop(now + 0.11 + i * 0.07);
    }
  }

  public playImpact(strength = 0.6) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.15, Math.min(1, strength));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.38 * s, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.18 * s, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(filter).connect(ng).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  public playScoreChime(multiplier = 1) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = 440 + Math.min(8, multiplier) * 55;
    [base, base * 1.25].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.09, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.22);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.24);
    });
  }

  public dispose() {
    try {
      this.osc1?.stop();
      this.osc2?.stop();
      this.subOsc?.stop();
      this.turboOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup issues
    }
    this.ctx = null;
    this.started = false;
  }
}
