'use strict';

/**
 * 幽玄将棋 — High-Crispness Shogi SFX Synthesizer (Shogi Wars / Kiou inspired)
 * 100% original procedural physical synthesis (0 KB external assets, offline PWA ready).
 *
 * Pre-renders crisp multi-layered Mikurajima Tsuge & Hon-Kaya impact buffers on unlock
 * for ultra-low-latency, punchy "PASHI! / BASHI!" piece sounds on both PC and smartphones,
 * plus full match SEs: game start, capture, drop, promote, check, victory, defeat, and byoyomi ticks.
 */
window.ShogiAudio = (function () {
  let ctx = null;
  let noiseBuf = null;
  let irBuf = null;
  let masterGain = null;
  let masterComp = null;
  let convolver = null;
  let wetGain = null;
  let waveShaper = null;

  let enabled = true;
  let volume = 0.85;

  // Load persisted settings
  try {
    const saved = JSON.parse(localStorage.getItem('yugen_audio_sfx') || '{}');
    if (typeof saved.enabled === 'boolean') enabled = saved.enabled;
    if (typeof saved.volume === 'number' && Number.isFinite(saved.volume)) {
      volume = Math.max(0, Math.min(1, saved.volume));
    }
  } catch (_) {}

  function saveSettings() {
    try {
      localStorage.setItem('yugen_audio_sfx', JSON.stringify({ enabled, volume }));
    } catch (_) {}
  }

  const PIECE_PITCH = {
    K: 0.92, R: 0.95, B: 0.96, G: 1.00, S: 1.01, N: 1.05, L: 1.06, P: 1.10
  };

  function makeSoftClipCurve(amount) {
    const n = 2048;
    const curve = new Float32Array(n);
    const k = amount || 2.8;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return curve;
  }

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();

      const sr = ctx.sampleRate;
      // 0.6s crisp white/pink-tinted noise buffer for transients & wood crack
      noiseBuf = ctx.createBuffer(1, Math.floor(sr * 0.6), sr);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tight, bright tatami-room early reflection IR (0.14s) so hits stay super punchy
      const irLen = Math.floor(sr * 0.14);
      irBuf = ctx.createBuffer(2, irLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          const env = Math.pow(1 - t, 3.6);
          const raw = (Math.random() * 2 - 1) * env;
          lp = lp * 0.62 + raw * 0.38;
          // Distinct early reflection tap around 9ms and 19ms for room presence
          let tap = 0;
          if (i === Math.floor(sr * (ch === 0 ? 0.0085 : 0.0098))) tap = 0.42;
          if (i === Math.floor(sr * (ch === 0 ? 0.0185 : 0.0205))) tap = 0.24;
          d[i] = lp * 0.65 + tap;
        }
      }

      masterGain = ctx.createGain();
      masterGain.gain.value = enabled ? volume : 0;

      waveShaper = ctx.createWaveShaper();
      waveShaper.curve = makeSoftClipCurve(2.4);
      waveShaper.oversample = '2x';

      masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -8;
      masterComp.knee.value = 10;
      masterComp.ratio.value = 5;
      masterComp.attack.value = 0.001;
      masterComp.release.value = 0.06;

      waveShaper.connect(masterComp);
      masterComp.connect(masterGain);
      masterGain.connect(ctx.destination);

      convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      wetGain = ctx.createGain();
      wetGain.gain.value = 0.15;
      convolver.connect(wetGain);
      wetGain.connect(masterComp);
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function ready() {
    if (!enabled) return false;
    const c = ensureContext();
    if (!c) return false;
    if (c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    return true;
  }

  function unlock() {
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    // iOS Safari silent 1-sample kick to guarantee audio hardware wake
    if (c && c.state === 'running') {
      try {
        const b = c.createBuffer(1, 1, c.sampleRate);
        const s = c.createBufferSource();
        s.buffer = b;
        s.connect(c.destination);
        s.start(0);
      } catch (_) {}
    }
  }

  // Unlock smoothly on first user gesture (PC + iOS/Android touch)
  ['pointerdown', 'touchstart', 'keydown'].forEach((evName) => {
    window.addEventListener(evName, unlock, { once: true, passive: true });
  });

  function connectOut(node, wetScale) {
    node.connect(waveShaper);
    if (wetScale !== 0) {
      node.connect(convolver);
    }
  }

  function playNoiseBurst(tStart, dur, freq, q, peakGain, highShelfDb, filterType) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType || 'bandpass';
    flt.frequency.value = freq;
    flt.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, tStart);
    gain.gain.linearRampToValueAtTime(peakGain, tStart + 0.00035);
    gain.gain.exponentialRampToValueAtTime(0.0001, tStart + dur);

    src.connect(flt);
    if (highShelfDb) {
      const hs = ctx.createBiquadFilter();
      hs.type = 'highshelf';
      hs.frequency.value = 4200;
      hs.gain.value = highShelfDb;
      flt.connect(hs);
      hs.connect(gain);
    } else {
      flt.connect(gain);
    }
    connectOut(gain);
    src.start(tStart, Math.random() * 0.35, dur + 0.015);
  }

  function playTone(tStart, type, f0, f1, peakGain, dur, attack, wet) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, tStart);
    if (f1 && f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), tStart + Math.min(dur * 0.5, 0.025));
    }
    const g = ctx.createGain();
    const atk = attack || 0.0008;
    g.gain.setValueAtTime(0.0001, tStart);
    g.gain.linearRampToValueAtTime(peakGain, tStart + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, tStart + dur);
    osc.connect(g);
    connectOut(g, wet);
    osc.start(tStart);
    osc.stop(tStart + dur + 0.01);
  }

  /**
   * Subtle crisp wood click when selecting a piece or hand piece.
   */
  function playSelect() {
    if (!ready()) return;
    const now = ctx.currentTime + 0.003;
    playNoiseBurst(now, 0.006, 3900, 2.4, 0.22, 2);
    playTone(now, 'triangle', 1950, 1650, 0.09, 0.014, 0.0004, 0);
  }

  /**
   * Shogi Wars / Kiou inspired crisp & snappy wooden koma impact ("PASHI! / BASHI!").
   * opts: { pieceType, col (0..8), row (0..8), isDrop, isCapture, isPromote, isCheck }
   */
  function playMove(opts) {
    if (!ready()) return;
    const o = opts || {};
    const now = ctx.currentTime + 0.004;

    const pJit = 0.97 + Math.random() * 0.06;
    const gJit = 0.94 + Math.random() * 0.12;
    const qJit = 0.92 + Math.random() * 0.16;

    // Punchy Shogi Wars / Kiou intensity profiles
    let vel = 0.92;
    let preDelay = 0.0038 + Math.random() * 0.0014;
    let bodyMul = 1.15;
    let crackShelf = 4.5; // Bright crisp wooden snap!
    let bodyPitchOverride = 1.0;

    if (o.isCheck) {
      vel = 1.28; preDelay = 0.0022; bodyMul = 1.55; crackShelf = 7.0; bodyPitchOverride = 0.92;
    } else if (o.isCapture) {
      vel = 1.14; preDelay = 0.0030; bodyMul = 1.38; crackShelf = 5.8;
    } else if (o.isPromote) {
      vel = 1.10; preDelay = 0.0034; bodyMul = 1.28; crackShelf = 5.5;
    } else if (o.isDrop) {
      vel = 1.06; preDelay = 0.0026; bodyMul = 1.22; crackShelf = 6.2;
    }
    vel *= gJit;

    // Capture quick wood slide/knock before landing
    if (o.isCapture) {
      playNoiseBurst(now, 0.018, 1850 * pJit, 1.8, 0.24 * vel, 1);
      playTone(now, 'triangle', 1200 * pJit, 900 * pJit, 0.10 * vel, 0.016);
    }
    // Promotion crisp flip click
    if (o.isPromote) {
      playNoiseBurst(now + 0.006, 0.0055, 4200 * pJit, 2.5, 0.30 * vel, 3);
    }

    const t0 = now + (o.isCapture ? 0.030 : (o.isPromote ? 0.020 : 0));
    const t1 = t0 + preDelay;

    // Layer 1A: Ultra-crisp leading edge click ("Pa-")
    playNoiseBurst(t0, 0.0028, 4600 * pJit, 2.4 * qJit, 0.42 * vel, 3);

    // Layer 1B: Main sharp wooden slap transient ("-SHI!") — high-energy crack
    playNoiseBurst(t1, 0.0075, 3450 * pJit, 1.35 * qJit, 1.25 * vel, crackShelf);
    playNoiseBurst(t1, 0.0032, 6200 * pJit, 1.2, 0.65 * vel, 4, 'highpass');

    // Layer 2: Hard Mikurajima Tsuge wood modal ring (4 crisp non-harmonic resonances)
    const piecePitch = (PIECE_PITCH[o.pieceType] || 1.0) * pJit;
    const modes = [
      { type: 'triangle', f0: 1580 * piecePitch, f1: 1320 * piecePitch, g: 0.42 * vel, d: 0.022 },
      { type: 'sine',     f0: 2380 * piecePitch, f1: 2210 * piecePitch, g: 0.28 * vel, d: 0.015 },
      { type: 'sine',     f0: 3680 * piecePitch, f1: 3680 * piecePitch, g: 0.16 * vel, d: 0.010 },
      { type: 'sine',     f0: 5140 * piecePitch, f1: 5140 * piecePitch, g: 0.08 * vel, d: 0.006 }
    ];
    for (const m of modes) {
      playTone(t1, m.type, m.f0, m.f1, m.g, m.d, 0.00035);
    }

    // Layer 3: Thick Hon-Kaya board resonance (tight woody thump + mid-wood punch)
    const col = Number.isFinite(o.col) ? o.col : 4;
    const row = Number.isFinite(o.row) ? o.row : 4;
    const distNorm = Math.hypot(col - 4, row - 4) / 5.657;
    const bodyGainScale = (1.18 - 0.26 * distNorm) * bodyMul;
    const bodyFreqScale = (0.96 + 0.10 * distNorm) * bodyPitchOverride * pJit;
    const bodyDecayScale = 1.08 - 0.22 * distNorm;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 105;
    connectOut(hp);

    // 3A: Punchy board core thump
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(340 * bodyFreqScale, t1);
    bodyOsc.frequency.exponentialRampToValueAtTime(195 * bodyFreqScale, t1 + 0.012);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t1);
    bodyG.gain.linearRampToValueAtTime(0.54 * vel * bodyGainScale, t1 + 0.0008);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.072 * bodyDecayScale);
    bodyOsc.connect(bodyG);
    bodyG.connect(hp);
    bodyOsc.start(t1);
    bodyOsc.stop(t1 + 0.095 * bodyDecayScale);

    // 3B: Woody mid-band resonance ("Kotsu / Bashi" body)
    const woodSrc = ctx.createBufferSource();
    woodSrc.buffer = noiseBuf;
    const woodBp = ctx.createBiquadFilter();
    woodBp.type = 'bandpass';
    woodBp.frequency.value = 840 * bodyFreqScale;
    woodBp.Q.value = 3.4 * qJit;
    const woodG = ctx.createGain();
    woodG.gain.setValueAtTime(0.0001, t1);
    woodG.gain.linearRampToValueAtTime(0.75 * vel * bodyGainScale, t1 + 0.0006);
    woodG.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.042 * bodyDecayScale);
    woodSrc.connect(woodBp);
    woodBp.connect(woodG);
    woodG.connect(hp);
    woodSrc.start(t1, Math.random() * 0.3, 0.06);

    // Bonus SE layers for Promote & Check (Shogi Wars / Kiou crisp flair!)
    if (o.isPromote) {
      playPromoteSparkle(t1 + 0.012);
    }
    if (o.isCheck) {
      playCheckAccent(t1 + 0.008);
    }
  }

  /**
   * Crisp Japanese promotion chime ("Kiran!" — metallic suzu/koto high harmonic flourish).
   */
  function playPromoteSparkle(tStart) {
    const t = tStart || (ctx.currentTime + 0.01);
    // Pentatonic bright double harmonic shimmer
    playTone(t,        'triangle', 1174.66, 1174.66, 0.14, 0.18, 0.002); // D6
    playTone(t + 0.03, 'sine',     1760.00, 1760.00, 0.15, 0.24, 0.002); // A6
    playTone(t + 0.06, 'sine',     2349.32, 2349.32, 0.11, 0.30, 0.002); // D7
  }

  /**
   * Dramatic Check SE: Taiko drum "DON!" + sharp Hyoshigi wooden clapper "KA!".
   */
  function playCheckAccent(tStart) {
    const t = tStart || (ctx.currentTime + 0.01);
    // Deep taut taiko strike
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.085);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    osc.connect(g);
    connectOut(g);
    osc.start(t);
    osc.stop(t + 0.40);

    // Hyoshigi sharp wooden clack accent
    playNoiseBurst(t, 0.016, 2650, 4.2, 0.48, 3);
    playTone(t, 'triangle', 2280, 2240, 0.18, 0.065, 0.0008);
    playTone(t, 'sine',     3410, 3380, 0.10, 0.045, 0.0008);
  }

  /**
   * Match Start SE ("Taikyoku Kaishi!" — crisp hyoshigi clapper + resonant taiko + koto sweep).
   */
  function playGameStart() {
    if (!ready()) return;
    const now = ctx.currentTime + 0.02;
    // Hyoshigi "KA-N!"
    playNoiseBurst(now, 0.022, 2400, 4.5, 0.55, 3);
    playTone(now, 'triangle', 2180, 2150, 0.22, 0.11, 0.0008);
    playTone(now, 'sine',     3280, 3260, 0.12, 0.07, 0.0008);

    // Taiko "DON!" slightly after
    const tTaiko = now + 0.10;
    playTone(tTaiko, 'sine', 150, 62, 0.52, 0.48, 0.004);
    playNoiseBurst(tTaiko, 0.035, 520, 1.5, 0.24, -2);

    // Rising Japanese koto glissando (Miyako-bushi pentatonic D-E-G-A-D)
    const notes = [293.66, 329.63, 440.00, 587.33, 880.00];
    notes.forEach((f, idx) => {
      const nt = now + 0.14 + idx * 0.045;
      playTone(nt, 'triangle', f, f, 0.14, 0.42, 0.003);
      playTone(nt, 'sine', f * 2, f * 2, 0.05, 0.22, 0.002);
    });
  }

  /**
   * Victory Fanfare SE (Japanese triumphant chord + taiko + koto flourish).
   */
  function playVictory() {
    if (!ready()) return;
    const now = ctx.currentTime + 0.02;
    // Double taiko celebration
    playTone(now,        'sine', 155, 68, 0.50, 0.35, 0.004);
    playTone(now + 0.18, 'sine', 165, 64, 0.62, 0.65, 0.004);
    playNoiseBurst(now + 0.18, 0.03, 1800, 2.5, 0.32, 2);

    // Triumphant Japanese major-pentatonic fanfare (D - A - B - D - F# - A - D)
    const chord = [
      { t: 0.00, f: 440.00, d: 0.35, g: 0.16 },
      { t: 0.10, f: 587.33, d: 0.38, g: 0.18 },
      { t: 0.20, f: 659.25, d: 0.42, g: 0.18 },
      { t: 0.32, f: 880.00, d: 0.95, g: 0.22 },
      { t: 0.34, f: 1174.66, d: 1.05, g: 0.18 },
      { t: 0.36, f: 1479.98, d: 1.10, g: 0.12 }
    ];
    for (const n of chord) {
      playTone(now + n.t, 'triangle', n.f, n.f, n.g, n.d, 0.006);
      playTone(now + n.t, 'sine', n.f * 2, n.f * 2, n.g * 0.35, n.d * 0.65, 0.004);
    }
  }

  /**
   * Defeat / Resignation SE (Respectful, poignant low koto & temple bell cadence).
   */
  function playDefeat() {
    if (!ready()) return;
    const now = ctx.currentTime + 0.02;
    const notes = [
      { t: 0.00, f: 440.00, d: 0.42 },
      { t: 0.22, f: 392.00, d: 0.48 },
      { t: 0.46, f: 311.13, d: 0.65 },
      { t: 0.72, f: 293.66, d: 1.35 }
    ];
    for (const n of notes) {
      playTone(now + n.t, 'triangle', n.f, n.f, 0.14, n.d, 0.008);
      playTone(now + n.t, 'sine', n.f * 0.5, n.f * 0.5, 0.10, n.d * 1.1, 0.01);
    }
  }

  /**
   * Neutral Endgame Bell (used for draws, spectator game end, etc.).
   */
  function playEndgameBell() {
    if (!ready()) return;
    const now = ctx.currentTime + 0.01;
    const freqs = [528, 1058, 1592];
    const gains = [0.16, 0.07, 0.03];
    for (let i = 0; i < freqs.length; i++) {
      playTone(now, 'sine', freqs[i], freqs[i], gains[i], 1.55, 0.012);
    }
  }

  /**
   * Crisp wooden byoyomi tick (last 5 seconds).
   */
  function playTick(urgent) {
    if (!ready()) return;
    const now = ctx.currentTime + 0.004;
    // Crisp hyoshigi-like wood block tick
    playNoiseBurst(now, 0.010, urgent ? 2900 : 2100, 4.5, urgent ? 0.42 : 0.26, 2);
    playTone(now, 'triangle', urgent ? 1320 : 940, urgent ? 1120 : 820, urgent ? 0.22 : 0.13, 0.055, 0.0006, 0);
  }

  function setEnabled(v) {
    enabled = Boolean(v);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.015);
    }
    saveSettings();
  }

  function isEnabled() { return enabled; }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.015);
    }
    saveSettings();
  }

  function getVolume() { return volume; }

  function getContext() { return ensureContext(); }

  return {
    unlock,
    getContext,
    playSelect,
    playMove,
    playGameStart,
    playVictory,
    playDefeat,
    playEndgameBell,
    playTick,
    setEnabled,
    isEnabled,
    setVolume,
    getVolume
  };
})();
