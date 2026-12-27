export type WhistleVariant = 'kickoff' | 'halftime' | 'fulltime' | 'foul' | 'card' | 'penalty';

export type SoundSettings = {
  muted: boolean;
  volume: number; // 0..1
};

type SettingsListener = (settings: SoundSettings) => void;

class StadiumSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private whiteBuffer: AudioBuffer | null = null;
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  private crowdNodes: {
    rumbleSrc: AudioBufferSourceNode;
    murmurSrc: AudioBufferSourceNode;
    lfo1: OscillatorNode;
    lfo2: OscillatorNode;
    drumTimer: number | null;
    baseGain: GainNode;
    murmurFilter: BiquadFilterNode;
  } | null = null;

  private crowdActive = false;
  private crowdTargetLevel = 0;

  private settings: SoundSettings = {
    muted: false,
    volume: 0.75,
  };

  private listeners = new Set<SettingsListener>();
  private lastEventPlayedAt: Record<string, number> = {};

  getSettings(): SoundSettings {
    return { ...this.settings };
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    listener(this.getSettings());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSettings() {
    const snap = this.getSettings();
    this.listeners.forEach((fn) => fn(snap));
  }

  setMuted(muted: boolean) {
    this.settings = { ...this.settings, muted };
    this.applyMasterGain();
    this.emitSettings();
  }

  toggleMute(): boolean {
    const next = !this.settings.muted;
    this.setMuted(next);
    if (!next) {
      this.unlock();
      this.playWhistle('foul', 0.45);
    }
    return next;
  }

  setVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    this.settings = {
      muted: clamped === 0 ? true : this.settings.muted && clamped > 0 ? false : this.settings.muted,
      volume: clamped,
    };
    this.applyMasterGain();
    this.emitSettings();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.16;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.settings.muted ? 0 : this.settings.volume;

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.95;

        this.crowdGain = this.ctx.createGain();
        this.crowdGain.gain.value = 0.0001;

        this.sfxGain.connect(this.compressor);
        this.crowdGain.connect(this.compressor);
        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.buildNoiseBuffers();
      } catch {
        return null;
      }
    }

    return this.ctx;
  }

  private applyMasterGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.settings.muted ? 0 : this.settings.volume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.04);
  }

  private buildNoiseBuffers() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const length = sr * 4;

    // White noise
    const white = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = white.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    this.whiteBuffer = white;

    // Pink noise (Paul Kellet refined algorithm) — natural crowd base
    const pink = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = pink.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    this.pinkBuffer = pink;

    // Brown noise — deep stadium rumble
    const brown = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = brown.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * w) / 1.02;
        lastOut = data[i];
        data[i] *= 2.8;
      }
    }
    this.brownBuffer = brown;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  private canTrigger(key: string, minIntervalMs: number): boolean {
    const now = performance.now();
    const prev = this.lastEventPlayedAt[key] ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastEventPlayedAt[key] = now;
    return true;
  }

  private isAudible(): boolean {
    return !this.settings.muted && this.settings.volume > 0.005;
  }

  // ==================== TORCIDA AMBIENTE (LOOP) ====================

  startCrowdAmbience(intensity = 0.22) {
    if (!this.isAudible()) {
      this.crowdTargetLevel = intensity;
      // Start graph silently so unmuting kicks right in
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.crowdGain || !this.brownBuffer || !this.pinkBuffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    this.crowdTargetLevel = intensity;

    if (!this.crowdNodes) {
      const baseGain = ctx.createGain();
      baseGain.gain.value = 1;
      baseGain.connect(this.crowdGain);

      // Layer 1: Deep stadium bowl rumble
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = this.brownBuffer;
      rumbleSrc.loop = true;

      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 340;
      rumbleFilter.Q.value = 0.8;

      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0.55;

      rumbleSrc.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(baseGain);

      // Layer 2: Vocal crowd murmur in mid frequencies
      const murmurSrc = ctx.createBufferSource();
      murmurSrc.buffer = this.pinkBuffer;
      murmurSrc.loop = true;

      const murmurFilter = ctx.createBiquadFilter();
      murmurFilter.type = 'bandpass';
      murmurFilter.frequency.value = 780;
      murmurFilter.Q.value = 0.7;

      const murmurGain = ctx.createGain();
      murmurGain.gain.value = 0.52;

      murmurSrc.connect(murmurFilter);
      murmurFilter.connect(murmurGain);
      murmurGain.connect(baseGain);

      // Gentle breathing LFOs so the stadium sounds alive
      const lfo1 = ctx.createOscillator();
      lfo1.type = 'sine';
      lfo1.frequency.value = 0.16;
      const lfo1Depth = ctx.createGain();
      lfo1Depth.gain.value = 0.12;
      lfo1.connect(lfo1Depth);
      lfo1Depth.connect(murmurGain.gain);

      const lfo2 = ctx.createOscillator();
      lfo2.type = 'sine';
      lfo2.frequency.value = 0.09;
      const lfo2Depth = ctx.createGain();
      lfo2Depth.gain.value = 140;
      lfo2.connect(lfo2Depth);
      lfo2Depth.connect(murmurFilter.frequency);

      rumbleSrc.start();
      murmurSrc.start();
      lfo1.start();
      lfo2.start();

      // Subtle distant Brazilian stadium surdo drum cadence
      const drumTimer = window.setInterval(() => {
        if (!this.crowdActive || !this.isAudible() || this.crowdTargetLevel < 0.18) return;
        this.playDistantSurdoPulse();
      }, 2400);

      this.crowdNodes = {
        rumbleSrc,
        murmurSrc,
        lfo1,
        lfo2,
        drumTimer,
        baseGain,
        murmurFilter,
      };
    }

    this.crowdActive = true;
    this.setCrowdIntensity(intensity);
  }

  setCrowdIntensity(level: number, smoothSec = 0.45) {
    this.crowdTargetLevel = Math.max(0, Math.min(0.65, level));
    if (!this.ctx || !this.crowdGain) return;
    const now = this.ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(now);
    this.crowdGain.gain.setTargetAtTime(Math.max(0.0001, this.crowdTargetLevel), now, smoothSec);
  }

  stopCrowdAmbience() {
    this.crowdActive = false;
    this.crowdTargetLevel = 0;
    if (!this.ctx || !this.crowdGain) return;
    const now = this.ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(now);
    this.crowdGain.gain.setTargetAtTime(0.0001, now, 0.25);

    if (this.crowdNodes) {
      const nodes = this.crowdNodes;
      this.crowdNodes = null;
      if (nodes.drumTimer !== null) {
        window.clearInterval(nodes.drumTimer);
      }
      window.setTimeout(() => {
        try {
          nodes.rumbleSrc.stop();
          nodes.murmurSrc.stop();
          nodes.lfo1.stop();
          nodes.lfo2.stop();
          nodes.baseGain.disconnect();
        } catch {
          // ignore already stopped
        }
      }, 650);
    }
  }

  private swellCrowdTemporarily(peakLevel: number, holdSec: number) {
    if (!this.crowdActive || !this.ctx || !this.crowdGain) return;
    const restore = this.crowdTargetLevel || 0.2;
    const now = this.ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(now);
    this.crowdGain.gain.setTargetAtTime(peakLevel, now, 0.08);
    this.crowdGain.gain.setTargetAtTime(restore, now + holdSec, 0.7);
  }

  private playDistantSurdoPulse() {
    const ctx = this.ctx;
    if (!ctx || !this.crowdGain) return;
    const t = ctx.currentTime;
    // Two soft distant stadium bass drum hits: "bum ... bum-bum"
    const hits = [0, 0.38, 0.62];
    hits.forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 78 : 72, t + offset);
      osc.frequency.exponentialRampToValueAtTime(42, t + offset + 0.24);

      gain.gain.setValueAtTime(0.0001, t + offset);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.09, t + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.28);

      osc.connect(gain);
      gain.connect(this.crowdGain!);
      osc.start(t + offset);
      osc.stop(t + offset + 0.3);
    });
  }

  // ==================== APITO DE JUIZ ====================

  private playSingleWhistleBlast(startOffset: number, duration: number, gainScale = 1) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const t0 = ctx.currentTime + startOffset;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(0.24 * gainScale, t0 + 0.018);
    env.gain.setValueAtTime(0.21 * gainScale, t0 + Math.max(0.04, duration - 0.045));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2900;
    bp.Q.value = 3.2;

    // Pea trill LFO (gives authentic vibrating referee whistle sound)
    const trill = ctx.createOscillator();
    trill.type = 'sine';
    trill.frequency.value = 36;
    const trillGain = ctx.createGain();
    trillGain.gain.value = 0.085 * gainScale;
    trill.connect(trillGain);
    trillGain.connect(env.gain);

    // Dual slightly detuned high frequencies
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(2810, t0);
    osc1.frequency.linearRampToValueAtTime(2920, t0 + 0.04);
    osc1.frequency.setValueAtTime(2890, t0 + duration - 0.03);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(3010, t0);
    osc2.frequency.linearRampToValueAtTime(3080, t0 + 0.04);

    // Breath air hiss
    if (this.whiteBuffer) {
      const air = ctx.createBufferSource();
      air.buffer = this.whiteBuffer;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.value = 3400;
      airFilter.Q.value = 2;
      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, t0);
      airGain.gain.linearRampToValueAtTime(0.07 * gainScale, t0 + 0.02);
      airGain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      air.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(this.sfxGain);
      air.start(t0);
      air.stop(t0 + duration + 0.02);
    }

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(env);
    env.connect(this.sfxGain);

    osc1.start(t0);
    osc2.start(t0);
    trill.start(t0);

    osc1.stop(t0 + duration + 0.02);
    osc2.stop(t0 + duration + 0.02);
    trill.stop(t0 + duration + 0.02);
  }

  playWhistle(variant: WhistleVariant = 'foul', volumeScale = 1) {
    if (!this.isAudible()) return;
    if (!this.canTrigger(`whistle-${variant}`, variant === 'foul' ? 280 : 180)) return;
    this.unlock();

    switch (variant) {
      case 'kickoff':
        this.playSingleWhistleBlast(0, 0.52, volumeScale);
        break;
      case 'halftime':
        this.playSingleWhistleBlast(0, 0.24, volumeScale);
        this.playSingleWhistleBlast(0.32, 0.52, volumeScale);
        break;
      case 'fulltime':
        this.playSingleWhistleBlast(0, 0.22, volumeScale);
        this.playSingleWhistleBlast(0.28, 0.22, volumeScale);
        this.playSingleWhistleBlast(0.58, 0.72, volumeScale * 1.05);
        break;
      case 'card':
        this.playSingleWhistleBlast(0, 0.42, volumeScale * 1.05);
        break;
      case 'penalty':
        this.playSingleWhistleBlast(0, 0.62, volumeScale * 1.08);
        break;
      case 'foul':
      default:
        this.playSingleWhistleBlast(0, 0.3, volumeScale * 0.9);
        break;
    }
  }

  // ==================== CHUTE NA BOLA / REDE ====================

  playBallKick(intensity = 0.85, startOffset = 0) {
    if (!this.isAudible()) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const t0 = ctx.currentTime + startOffset;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, t0);
    osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.11);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.38 * intensity, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.14);

    if (this.whiteBuffer) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.whiteBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 1.2;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.14 * intensity, t0);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
      snap.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxGain);
      snap.start(t0);
      snap.stop(t0 + 0.07);
    }
  }

  private playNetSwish(startOffset = 0.14) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.whiteBuffer) return;
    const t0 = ctx.currentTime + startOffset;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, t0);
    filter.frequency.exponentialRampToValueAtTime(850, t0 + 0.22);
    filter.Q.value = 0.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.22, t0 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.28);
  }

  // ==================== GOL! ====================

  playGoal(isUserTeam: boolean) {
    if (!this.isAudible()) return;
    if (!this.canTrigger('goal', 650)) return;
    this.unlock();

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.pinkBuffer) return;

    this.playBallKick(1.0, 0);
    this.playNetSwish(0.12);

    const t0 = ctx.currentTime + 0.16;

    if (isUserTeam) {
      // Explosion of stadium roar ("GOOOOOOL!")
      this.swellCrowdTemporarily(0.56, 3.2);

      // Layer A: Broad stadium roar
      const roar = ctx.createBufferSource();
      roar.buffer = this.pinkBuffer;
      roar.loop = true;

      const roarFilter = ctx.createBiquadFilter();
      roarFilter.type = 'bandpass';
      roarFilter.frequency.setValueAtTime(420, t0);
      roarFilter.frequency.exponentialRampToValueAtTime(1050, t0 + 0.35);
      roarFilter.frequency.exponentialRampToValueAtTime(760, t0 + 3.0);
      roarFilter.Q.value = 0.55;

      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.0001, t0);
      roarGain.gain.linearRampToValueAtTime(0.68, t0 + 0.14);
      roarGain.gain.setValueAtTime(0.58, t0 + 1.5);
      roarGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.4);

      roar.connect(roarFilter);
      roarFilter.connect(roarGain);
      roarGain.connect(this.sfxGain);
      roar.start(t0);
      roar.stop(t0 + 3.5);

      // Layer B: Upper voice choir swell
      const choir = ctx.createBufferSource();
      choir.buffer = this.pinkBuffer;
      choir.loop = true;

      const choirFilter = ctx.createBiquadFilter();
      choirFilter.type = 'bandpass';
      choirFilter.frequency.setValueAtTime(1450, t0);
      choirFilter.frequency.linearRampToValueAtTime(1850, t0 + 0.5);
      choirFilter.Q.value = 1.1;

      const choirGain = ctx.createGain();
      choirGain.gain.setValueAtTime(0.0001, t0);
      choirGain.gain.linearRampToValueAtTime(0.32, t0 + 0.25);
      choirGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.9);

      choir.connect(choirFilter);
      choirFilter.connect(choirGain);
      choirGain.connect(this.sfxGain);
      choir.start(t0);
      choir.stop(t0 + 3.0);

      // Layer C: Stadium celebration horn chord (warm fanfare!)
      const notes = [261.63, 329.63, 392.0, 523.25]; // C major
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t0 + 0.18 + idx * 0.03);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1250, t0 + 0.18);
        lp.frequency.exponentialRampToValueAtTime(650, t0 + 1.4);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0 + 0.18 + idx * 0.03);
        g.gain.linearRampToValueAtTime(0.055, t0 + 0.26 + idx * 0.03);
        g.gain.setValueAtTime(0.045, t0 + 0.85);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.45);

        osc.connect(lp);
        lp.connect(g);
        g.connect(this.sfxGain!);
        osc.start(t0 + 0.18 + idx * 0.03);
        osc.stop(t0 + 1.5);
      });

      // Layer D: Joyful samba/surdo celebration beats
      [0.35, 0.72, 1.05, 1.42].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(i % 2 === 0 ? 96 : 82, t0 + offset);
        osc.frequency.exponentialRampToValueAtTime(44, t0 + offset + 0.22);
        g.gain.setValueAtTime(0.0001, t0 + offset);
        g.gain.linearRampToValueAtTime(0.28, t0 + offset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.25);
        osc.connect(g);
        g.connect(this.sfxGain!);
        osc.start(t0 + offset);
        osc.stop(t0 + offset + 0.27);
      });

      // Layer E: Brief cheering whistles
      this.playFanWhistle(0.55, 0.45, 2200, 1950, 0.04);
      this.playFanWhistle(0.92, 0.38, 2500, 2150, 0.032);
    } else {
      // Opponent scores: disappointed groan from home fans + mild away cheer
      this.swellCrowdTemporarily(0.32, 1.8);

      const groan = ctx.createBufferSource();
      groan.buffer = this.pinkBuffer;
      groan.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(640, t0);
      filter.frequency.exponentialRampToValueAtTime(290, t0 + 1.4);
      filter.Q.value = 1.25;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.45, t0 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.7);

      groan.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      groan.start(t0);
      groan.stop(t0 + 1.8);

      // Subtle low sigh tone
      const sigh = ctx.createOscillator();
      sigh.type = 'triangle';
      sigh.frequency.setValueAtTime(196, t0 + 0.15);
      sigh.frequency.exponentialRampToValueAtTime(123, t0 + 1.0);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t0 + 0.15);
      sg.gain.linearRampToValueAtTime(0.06, t0 + 0.32);
      sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
      sigh.connect(sg);
      sg.connect(this.sfxGain);
      sigh.start(t0 + 0.15);
      sigh.stop(t0 + 1.1);
    }
  }

  // ==================== RECLAMAÇÃO / VAIA DA TORCIDA ====================

  private playFanWhistle(
    startOffset: number,
    duration: number,
    startFreq: number,
    endFreq: number,
    volume: number
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    const t0 = ctx.currentTime + startOffset;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(volume, t0 + 0.04);
    g.gain.setValueAtTime(volume * 0.85, t0 + Math.max(0.05, duration - 0.09));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playCrowdComplaint(intensity: 'low' | 'medium' | 'high' = 'medium') {
    if (!this.isAudible()) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.pinkBuffer) return;

    const t0 = ctx.currentTime;
    const dur = intensity === 'high' ? 2.5 : intensity === 'medium' ? 1.7 : 1.0;
    const peak = intensity === 'high' ? 0.56 : intensity === 'medium' ? 0.42 : 0.25;

    this.swellCrowdTemporarily(intensity === 'high' ? 0.48 : 0.36, dur * 0.9);

    // Vocal protest formant ("BUUUUH / OHHH!")
    const boo = ctx.createBufferSource();
    boo.buffer = this.pinkBuffer;
    boo.loop = true;

    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(intensity === 'high' ? 680 : 590, t0);
    f1.frequency.exponentialRampToValueAtTime(340, t0 + dur * 0.85);
    f1.Q.value = 1.6;

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(peak, t0 + 0.14);
    g1.gain.setValueAtTime(peak * 0.85, t0 + dur * 0.5);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    boo.connect(f1);
    f1.connect(g1);
    g1.connect(this.sfxGain);
    boo.start(t0);
    boo.stop(t0 + dur + 0.05);

    // Piercing scattered whistles ("vaias") from the stands
    if (intensity === 'medium' || intensity === 'high') {
      const count = intensity === 'high' ? 6 : 3;
      for (let i = 0; i < count; i++) {
        const delay = 0.08 + i * (intensity === 'high' ? 0.22 : 0.28) + Math.random() * 0.12;
        const wDur = 0.32 + Math.random() * 0.32;
        const fStart = 1750 + Math.random() * 750;
        const fEnd = fStart - (180 + Math.random() * 260);
        this.playFanWhistle(
          delay,
          wDur,
          fStart,
          fEnd,
          intensity === 'high' ? 0.048 : 0.036
        );
      }
    }
  }

  // ==================== CARTÃO AMARELO / VERMELHO ====================

  playYellowCard() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('yellow-card', 450)) return;
    this.unlock();

    this.playWhistle('card', 0.92);
    window.setTimeout(() => {
      if (this.isAudible()) {
        this.playCrowdComplaint('medium');
      }
    }, 280);
  }

  playRedCard() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('red-card', 550)) return;
    this.unlock();

    // Double urgent referee whistle
    this.playSingleWhistleBlast(0, 0.28, 1.05);
    this.playSingleWhistleBlast(0.34, 0.56, 1.12);

    // Heavy dramatic crowd outrage & intense vaia
    window.setTimeout(() => {
      if (this.isAudible()) {
        this.playCrowdComplaint('high');
      }
    }, 360);
  }

  // ==================== DEFESA DIFÍCIL / QUASE GOL ====================

  playBigSave() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('big-save', 500)) return;
    this.unlock();

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.pinkBuffer) return;

    this.playBallKick(0.75, 0);

    // Collective "UUUH!" gasp
    const t0 = ctx.currentTime + 0.08;
    const gasp = ctx.createBufferSource();
    gasp.buffer = this.pinkBuffer;
    gasp.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, t0);
    filter.frequency.exponentialRampToValueAtTime(980, t0 + 0.16);
    filter.frequency.exponentialRampToValueAtTime(340, t0 + 0.92);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.42, t0 + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);

    gasp.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    gasp.start(t0);
    gasp.stop(t0 + 1.1);

    // Followed by quick applause bursts
    window.setTimeout(() => {
      if (this.isAudible()) {
        this.playApplause(0.75, 0.55);
      }
    }, 620);
  }

  // ==================== LESÃO ====================

  playInjury() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('injury', 500)) return;
    this.unlock();

    this.playWhistle('foul', 0.78);
    window.setTimeout(() => {
      if (this.isAudible()) {
        this.playCrowdComplaint('low');
      }
    }, 260);
  }

  // ==================== APLAUSOS / SUBSTITUIÇÃO ====================

  playApplause(duration = 1.25, volumeScale = 1) {
    if (!this.isAudible()) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.whiteBuffer) return;

    const t0 = ctx.currentTime;
    const claps = Math.max(6, Math.floor(duration * 14));
    for (let i = 0; i < claps; i++) {
      const offset = Math.random() * duration;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100 + Math.random() * 1400;
      filter.Q.value = 1.5;

      const g = ctx.createGain();
      const amp = (0.045 + Math.random() * 0.04) * volumeScale;
      g.gain.setValueAtTime(0.0001, t0 + offset);
      g.gain.linearRampToValueAtTime(amp, t0 + offset + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.045 + Math.random() * 0.03);

      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(t0 + offset);
      src.stop(t0 + offset + 0.09);
    }
  }

  playSubstitution() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('sub', 450)) return;
    this.unlock();
    this.playApplause(1.3, 0.85);
  }

  // ==================== PÊNALTIS ====================

  playPenaltyMoment(scored: boolean, isUserTeam: boolean) {
    if (!this.isAudible()) return;
    if (!this.canTrigger('penalty-moment', 350)) return;
    this.unlock();
    this.playBallKick(0.95, 0);
    window.setTimeout(() => {
      if (!this.isAudible()) return;
      if (scored) {
        this.playGoal(isUserTeam);
      } else {
        this.playBigSave();
      }
    }, 120);
  }

  // ==================== RESULTADO FINAL / VITÓRIA ====================

  playFullTimeReaction(outcome: 'win' | 'draw' | 'loss') {
    if (!this.isAudible()) return;
    this.unlock();
    this.playWhistle('fulltime', 1.0);

    window.setTimeout(() => {
      if (!this.isAudible()) return;
      if (outcome === 'win') {
        this.playApplause(2.1, 1.1);
        this.playVictoryChord();
      } else if (outcome === 'draw') {
        this.playApplause(1.1, 0.7);
      } else {
        this.playCrowdComplaint('low');
      }
    }, 780);
  }

  playVictoryChord() {
    if (!this.isAudible()) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const t0 = ctx.currentTime;
    const melody = [
      { f: 392.0, t: 0, d: 0.18 },
      { f: 523.25, t: 0.16, d: 0.18 },
      { f: 659.25, t: 0.32, d: 0.55 },
    ];
    melody.forEach((n) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.f, t0 + n.t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + n.t);
      g.gain.linearRampToValueAtTime(0.11, t0 + n.t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.t + n.d);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t0 + n.t);
      osc.stop(t0 + n.t + n.d + 0.02);
    });
  }

  playNotificationPing() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('notif', 300)) return;
    this.unlock();
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const t0 = ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0 + i * 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + i * 0.09);
      g.gain.linearRampToValueAtTime(0.08, t0 + i * 0.09 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 0.22);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t0 + i * 0.09);
      osc.stop(t0 + i * 0.09 + 0.25);
    });
  }

  playSaveConfirm() {
    if (!this.isAudible()) return;
    if (!this.canTrigger('save', 250)) return;
    this.unlock();
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const t0 = ctx.currentTime;
    [440, 554.37, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0 + i * 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + i * 0.055);
      g.gain.linearRampToValueAtTime(0.055, t0 + i * 0.055 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.055 + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t0 + i * 0.055);
      osc.stop(t0 + i * 0.055 + 0.2);
    });
  }
}

export const soundEngine = new StadiumSoundEngine();
