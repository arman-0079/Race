import type { CarSpec, WeatherMode } from './types';

// Note frequencies in Hz for our Am -> F -> C -> G 132 BPM night-drive synthwave anthem
const BASS_ROOTS = [
  55.0, 55.0, 55.0, 55.0, // A1
  43.65, 43.65, 43.65, 43.65, // F1
  65.41, 65.41, 65.41, 65.41, // C2
  49.0, 49.0, 49.0, 49.0, // G1
];
const ARP_CHORDS: number[][] = [
  [220.0, 261.63, 329.63, 440.0], // Am
  [174.61, 220.0, 261.63, 349.23], // F
  [196.0, 261.63, 329.63, 392.0], // C
  [196.0, 246.94, 293.66, 392.0], // G
];
const LEAD_PATTERN: (number | null)[] = [
  659.25, null, 523.25, 587.33, 659.25, null, 783.99, 659.25,
  523.25, null, 440.0, 523.25, 659.25, null, 587.33, null,
];

function createTunnelImpulseBuffer(ctx: AudioContext, duration = 1.65): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * duration);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Rich early reflections + smooth warm exponential tunnel decay
      const env = Math.pow(1 - t, 2.35) * (0.85 + 0.15 * Math.sin(i * 0.015 + ch));
      const white = Math.random() * 2 - 1;
      lp = lp * 0.62 + white * 0.38;
      data[i] = lp * env;
    }
  }
  return buf;
}

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private reverbReturnGain: GainNode | null = null;

  private engineGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private osc3: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineDrive: WaveShaperNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  // Dynamic weather rain bed
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  // Rival proximity rumble layer
  private rivalOsc: OscillatorNode | null = null;
  private rivalFilter: BiquadFilterNode | null = null;
  private rivalGain: GainNode | null = null;

  // Synthesized night-drive arcade soundtrack sequencer
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicMuted = false;
  private musicDuck = 1.0;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;
  private profile: CarSpec['soundProfile'] = 'rotary';
  private lastThrottle = false;
  private lastGear = 1;

  private makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    const k = amount;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  public unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.36;
      this.masterGain.connect(this.ctx.destination);

      // Tunnel echo convolution reverb bus
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createTunnelImpulseBuffer(this.ctx, 1.65);

      this.reverbSendGain = this.ctx.createGain();
      this.reverbSendGain.gain.value = 0.06;

      this.reverbReturnGain = this.ctx.createGain();
      this.reverbReturnGain.gain.value = 0.72;

      this.reverbSendGain.connect(this.reverbNode).connect(this.reverbReturnGain).connect(this.masterGain);

      // Richer multi-harmonic engine bus with subtle exhaust saturation
      this.engineDrive = this.ctx.createWaveShaper();
      this.engineDrive.curve = this.makeDriveCurve(6.5);
      this.engineDrive.oversample = '2x';

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 920;
      this.engineFilter.Q.value = 2.6;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.engineDrive.connect(this.engineFilter).connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineGain.connect(this.reverbSendGain);

      this.osc1 = this.ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc2 = this.ctx.createOscillator();
      this.osc2.type = 'triangle';
      this.osc3 = this.ctx.createOscillator();
      this.osc3.type = 'sawtooth';
      this.osc3.detune.value = 9;
      this.subOsc = this.ctx.createOscillator();
      this.subOsc.type = 'square';

      const osc1Gain = this.ctx.createGain();
      osc1Gain.gain.value = 0.38;
      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.32;
      const osc3Gain = this.ctx.createGain();
      osc3Gain.gain.value = 0.16;
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.14;

      this.osc1.connect(osc1Gain).connect(this.engineDrive);
      this.osc2.connect(osc2Gain).connect(this.engineDrive);
      this.osc3.connect(osc3Gain).connect(this.engineDrive);
      this.subOsc.connect(subGain).connect(this.engineDrive);

      this.osc1.start();
      this.osc2.start();
      this.osc3.start();
      this.subOsc.start();

      // Turbo spool whistle
      this.turboOsc = this.ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 1800;
      this.turboGain = this.ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.masterGain);
      this.turboGain.connect(this.reverbSendGain);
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

      // Tire screech loop (echoes inside tunnel!)
      const tireNoise = this.ctx.createBufferSource();
      tireNoise.buffer = this.noiseBuffer;
      tireNoise.loop = true;

      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'bandpass';
      this.tireFilter.frequency.value = 1350;
      this.tireFilter.Q.value = 5.5;

      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0;
      tireNoise.connect(this.tireFilter).connect(this.tireGain);
      this.tireGain.connect(this.masterGain);
      this.tireGain.connect(this.reverbSendGain);
      tireNoise.start();

      // Speed-reactive wind rush & road rumble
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

      // Continuous rain / wet-road patter bed
      const rainNoise = this.ctx.createBufferSource();
      rainNoise.buffer = this.noiseBuffer;
      rainNoise.loop = true;
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1650;
      this.rainFilter.Q.value = 0.7;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainNoise.connect(this.rainFilter).connect(this.rainGain).connect(this.masterGain);
      rainNoise.start();

      // Subtle rival proximity engine rumble
      this.rivalOsc = this.ctx.createOscillator();
      this.rivalOsc.type = 'sawtooth';
      this.rivalOsc.frequency.value = 98;
      this.rivalFilter = this.ctx.createBiquadFilter();
      this.rivalFilter.type = 'lowpass';
      this.rivalFilter.frequency.value = 460;
      this.rivalGain = this.ctx.createGain();
      this.rivalGain.gain.value = 0;
      this.rivalOsc.connect(this.rivalFilter).connect(this.rivalGain);
      this.rivalGain.connect(this.masterGain);
      this.rivalGain.connect(this.reverbSendGain);
      this.rivalOsc.start();

      // Synthesized night-drive arcade soundtrack bus
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : 0.24;
      this.musicGain.connect(this.masterGain);

      this.startMusicSequencer();

      this.started = true;
      this.setProfile(this.profile);
    } catch {
      // Ignore audio initialization failures cleanly
    }
  }

  private startMusicSequencer() {
    if (this.musicTimer !== null) return;
    // 132 BPM -> 16th note step = 113.6 ms
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.muted || this.musicMuted || this.ctx.state !== 'running') {
        return;
      }
      const now = this.ctx.currentTime;
      const step = this.musicStep % 64;
      const bar = Math.floor(step / 16); // 0..3 (Am, F, C, G)
      const beat = step % 16;
      const duck = this.musicDuck;

      // Kick drum on 0, 4, 8, 12
      if (beat % 4 === 0) {
        const kick = this.ctx.createOscillator();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(148, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
        const kg = this.ctx.createGain();
        kg.gain.setValueAtTime(0.42 * duck, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        kick.connect(kg).connect(this.musicGain);
        kick.start(now);
        kick.stop(now + 0.15);
      }

      // Snare on 4, 12
      if (this.noiseBuffer && (beat === 4 || beat === 12)) {
        const sn = this.ctx.createBufferSource();
        sn.buffer = this.noiseBuffer;
        const sf = this.ctx.createBiquadFilter();
        sf.type = 'highpass';
        sf.frequency.value = 1150;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.18 * duck, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        sn.connect(sf).connect(sg).connect(this.musicGain);
        sn.start(now);
        sn.stop(now + 0.12);
      }

      // Crisp offbeat hi-hat on 2, 6, 10, 14
      if (this.noiseBuffer && beat % 2 === 0 && beat % 4 !== 0) {
        const hh = this.ctx.createBufferSource();
        hh.buffer = this.noiseBuffer;
        const hf = this.ctx.createBiquadFilter();
        hf.type = 'highpass';
        hf.frequency.value = 6200;
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.065 * duck, now);
        hg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        hh.connect(hf).connect(hg).connect(this.musicGain);
        hh.start(now);
        hh.stop(now + 0.05);
      }

      // Driving 8th-note synthwave octave bassline
      if (beat % 2 === 0) {
        const root = BASS_ROOTS[bar * 4];
        const freq = beat % 4 === 2 ? root * 2 : root;
        const bass = this.ctx.createOscillator();
        bass.type = 'sawtooth';
        bass.frequency.setValueAtTime(freq, now);
        const bf = this.ctx.createBiquadFilter();
        bf.type = 'lowpass';
        bf.frequency.setValueAtTime(520, now);
        bf.frequency.exponentialRampToValueAtTime(160, now + 0.16);
        const bg = this.ctx.createGain();
        bg.gain.setValueAtTime(0.18 * duck, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        bass.connect(bf).connect(bg).connect(this.musicGain);
        bass.start(now);
        bass.stop(now + 0.2);
      }

      // Shimmering neon arpeggio
      const chord = ARP_CHORDS[bar];
      const arpFreq = chord[beat % chord.length];
      const arp = this.ctx.createOscillator();
      arp.type = 'triangle';
      arp.frequency.setValueAtTime(arpFreq * (step >= 32 ? 2 : 1), now);
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.06 * duck, now);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      arp.connect(ag).connect(this.musicGain);
      arp.start(now);
      arp.stop(now + 0.12);

      // Catchy lead hook on second half of 4-bar loop
      if (step >= 32) {
        const leadNote = LEAD_PATTERN[beat];
        if (leadNote) {
          const lead = this.ctx.createOscillator();
          lead.type = 'square';
          lead.frequency.setValueAtTime(leadNote, now);
          const lf = this.ctx.createBiquadFilter();
          lf.type = 'lowpass';
          lf.frequency.value = 2100;
          const lg = this.ctx.createGain();
          lg.gain.setValueAtTime(0.045 * duck, now);
          lg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
          lead.connect(lf).connect(lg).connect(this.musicGain);
          lead.start(now);
          lead.stop(now + 0.21);
        }
      }

      this.musicStep = (this.musicStep + 1) % 64;
    }, 113.6);
  }

  public setProfile(profile: CarSpec['soundProfile']) {
    this.profile = profile;
    if (!this.osc1 || !this.osc2 || !this.osc3) return;
    if (profile === 'rotary') {
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'sawtooth';
      this.osc3.detune.value = 14;
    } else if (profile === 'inline6') {
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'triangle';
      this.osc3.detune.value = 6;
    } else {
      this.osc1.type = 'square';
      this.osc2.type = 'sawtooth';
      this.osc3.detune.value = 10;
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.36, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted() {
    return this.muted;
  }

  public setMusicMuted(muted: boolean) {
    this.musicMuted = muted;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(muted ? 0 : 0.24, this.ctx.currentTime, 0.08);
    }
  }

  public isMusicMuted() {
    return this.musicMuted;
  }

  public update(
    rpmNorm: number,
    throttle: boolean,
    gear: number,
    slipRatio: number,
    speedKmh: number,
    isNitro: boolean,
    active: boolean,
    tunnelFactor = 0,
    weather: WeatherMode = 'clear',
    rivalDistance = 999
  ) {
    if (
      !this.started ||
      !this.ctx ||
      !this.osc1 ||
      !this.osc2 ||
      !this.osc3 ||
      !this.subOsc ||
      !this.engineGain ||
      !this.engineFilter ||
      !this.turboOsc ||
      !this.turboGain ||
      !this.tireGain ||
      !this.tireFilter
    ) {
      return;
    }

    const now = this.ctx.currentTime;

    // Smoothly ramp Tunnel Echo Reverb wet send!
    if (this.reverbSendGain) {
      const wetTarget = 0.06 + Math.max(0, Math.min(1, tunnelFactor)) * 0.54;
      this.reverbSendGain.gain.setTargetAtTime(wetTarget, now, 0.18);
    }

    // Rain / storm ambient bed (muffled inside tunnel!)
    if (this.rainGain && this.rainFilter) {
      const rainTarget =
        weather === 'storm' ? 0.19 : weather === 'rain' ? 0.13 : weather === 'misty' ? 0.035 : 0;
      const tunnelMuffle = 1 - Math.max(0, Math.min(1, tunnelFactor)) * 0.65;
      this.rainGain.gain.setTargetAtTime(rainTarget * tunnelMuffle, now, 0.25);
      this.rainFilter.frequency.setTargetAtTime(weather === 'storm' ? 1280 : 1780, now, 0.2);
    }

    // Gentle music ducking when paused / title / photo mode
    this.musicDuck = active ? 1.0 : 0.42;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.015, now, 0.15);
      this.tireGain.gain.setTargetAtTime(0, now, 0.08);
      this.turboGain.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.12);
      this.rivalGain?.gain.setTargetAtTime(0, now, 0.12);
      this.osc1.frequency.setTargetAtTime(52, now, 0.12);
      this.osc2.frequency.setTargetAtTime(78, now, 0.12);
      this.osc3.frequency.setTargetAtTime(104, now, 0.12);
      this.subOsc.frequency.setTargetAtTime(26, now, 0.12);
      return;
    }

    const baseFreq =
      this.profile === 'rotary'
        ? 92 + rpmNorm * 270
        : this.profile === 'inline6'
          ? 62 + rpmNorm * 200
          : 74 + rpmNorm * 240;

    const harmonicRatio =
      this.profile === 'rotary' ? 1.5 : this.profile === 'inline6' ? 1.333 : 2.0;

    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.osc2.frequency.setTargetAtTime(baseFreq * harmonicRatio, now, 0.03);
    this.osc3.frequency.setTargetAtTime(baseFreq * 2.0, now, 0.03);
    this.subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);

    const load = throttle || isNitro ? 1.0 : 0.48;
    const engineVol = (0.14 + rpmNorm * 0.24) * load + (isNitro ? 0.08 : 0);
    this.engineGain.gain.setTargetAtTime(engineVol, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(
      480 + rpmNorm * 2050 + (throttle ? 540 : 0) + (isNitro ? 680 : 0) + tunnelFactor * 380,
      now,
      0.05
    );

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

    // Tire screech scaled by slip ratio, speed, and slightly softer on wet asphalt
    const wetMute = weather === 'rain' || weather === 'storm' ? 0.65 : 1.0;
    const screech = Math.max(0, Math.min(1, (slipRatio - 0.2) * 1.45)) * Math.min(1, speedKmh / 35) * wetMute;
    this.tireGain.gain.setTargetAtTime(screech * 0.22, now, 0.05);
    this.tireFilter.frequency.setTargetAtTime(1050 + screech * 580 + Math.min(speedKmh, 180) * 1.8, now, 0.06);

    // Speed-reactive wind rush & road rumble
    if (this.windGain && this.windFilter) {
      const windNorm = Math.min(1, speedKmh / 210);
      this.windGain.gain.setTargetAtTime(windNorm * 0.095 + (isNitro ? 0.03 : 0), now, 0.08);
      this.windFilter.frequency.setTargetAtTime(220 + windNorm * 1150 + (isNitro ? 450 : 0), now, 0.08);
    }

    // Rival car proximity rumble
    if (this.rivalGain && this.rivalOsc) {
      const prox = Math.max(0, 1 - rivalDistance / 28);
      this.rivalGain.gain.setTargetAtTime(prox * prox * 0.14, now, 0.08);
      this.rivalOsc.frequency.setTargetAtTime(86 + prox * 62 + Math.sin(now * 2.1) * 8, now, 0.08);
    }
  }

  public playThunder() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(290, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 2.2);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.45, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 2.6);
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
    src.connect(filter).connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbSendGain) gain.connect(this.reverbSendGain);
    src.start(now);
    src.stop(now + 0.2);

    // Turbo stu-tu flutter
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
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.osc1?.stop();
      this.osc2?.stop();
      this.osc3?.stop();
      this.subOsc?.stop();
      this.turboOsc?.stop();
      this.rivalOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup issues
    }
    this.ctx = null;
    this.started = false;
  }
}
