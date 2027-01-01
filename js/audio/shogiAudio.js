'use strict';

/**
 * 4-Layer Physical Web Audio Shogi Koma Sound Synthesizer (Shogi Craftsman Spec).
 * Zero external audio files (0 KB)!
 * Synthesizes authentic Mikurajima Tsuge piece striking a thick Hyuga Hon-Kaya board
 * with two-stage wrist-snap click, 3 Tsuge wood modal resonances, board sound-well (heso)
 * position-dependent cavity resonance, and tatami room early reflections.
 */
window.ShogiAudio = (function () {
  let ctx = null;
  let noiseBuf = null;
  let irBuf = null;
  let masterComp = null;
  let convolver = null;
  let wetGain = null;
  let enabled = true;

  const PIECE_PITCH = {
    K: 0.93, R: 0.96, B: 0.96, G: 1.00, S: 1.00, N: 1.04, L: 1.04, P: 1.08
  };

  function ensureContext() {
    if (!enabled) return false;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();

      // Pre-generate 0.5s white noise buffer
      const sr = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, Math.floor(sr * 0.5), sr);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // Pre-generate 0.18s tatami & shoji room early-reflection IR (RT60 ~ 0.18s)
      const irLen = Math.floor(sr * 0.18);
      irBuf = ctx.createBuffer(2, irLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          const env = Math.pow(1 - t, 3.2);
          const raw = (Math.random() * 2 - 1) * env;
          lp = lp * 0.72 + raw * 0.28; // ~1800 Hz soft tatami absorption
          d[i] = lp;
        }
      }

      masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -6;
      masterComp.knee.value = 12;
      masterComp.ratio.value = 6;
      masterComp.attack.value = 0.002;
      masterComp.release.value = 0.08;
      masterComp.connect(ctx.destination);

      convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      wetGain = ctx.createGain();
      wetGain.gain.value = 0.12;
      convolver.connect(wetGain);
      wetGain.connect(masterComp);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      return false; // Do not queue sounds while autoplay-locked; unlock cleanly on user interaction
    }
    return ctx.state === 'running';
  }

  // Unlock audio context smoothly on first user gesture
  ['pointerdown', 'keydown'].forEach((evName) => {
    window.addEventListener(evName, () => {
      if (enabled) ensureContext();
    }, { once: true, passive: true });
  });

  function connectOut(node) {
    node.connect(masterComp);
    node.connect(convolver);
  }

  function playNoiseBurst(tStart, dur, freq, q, peakGain, highShelfDb) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, tStart);
    gain.gain.linearRampToValueAtTime(peakGain, tStart + 0.0004);
    gain.gain.exponentialRampToValueAtTime(0.0001, tStart + dur);

    src.connect(bp);
    if (highShelfDb) {
      const hs = ctx.createBiquadFilter();
      hs.type = 'highshelf';
      hs.frequency.value = 5500;
      hs.gain.value = highShelfDb;
      bp.connect(hs);
      hs.connect(gain);
    } else {
      bp.connect(gain);
    }
    connectOut(gain);
    src.start(tStart, Math.random() * 0.35, dur + 0.01);
  }

  /**
   * Play realistic Hon-Kaya + Tsuge koma impact sound.
   * opts: { pieceType, col (0..8), row (0..8), isDrop, isCapture, isPromote, isCheck }
   */
  function playMove(opts) {
    if (!ensureContext()) return;
    const o = opts || {};
    const now = ctx.currentTime + 0.005;

    // Organic per-move jitter
    const pJit = 0.965 + Math.random() * 0.070;
    const gJit = 0.930 + Math.random() * 0.140;
    const qJit = 0.900 + Math.random() * 0.200;

    // Event preset selection (Craftsman spec)
    let vel = 0.72;
    let preDelay = 0.0055 + Math.random() * 0.0025;
    let bodyMul = 1.00;
    let attackShelf = -3.5;
    let bodyPitchOverride = 1.0;

    if (o.isCheck) {
      vel = 1.00; preDelay = 0.0025 + Math.random() * 0.0017; bodyMul = 1.38; attackShelf = -0.5; bodyPitchOverride = 0.92;
    } else if (o.isCapture) {
      vel = 0.88; preDelay = 0.0040 + Math.random() * 0.0015; bodyMul = 1.22; attackShelf = -2.2;
    } else if (o.isPromote) {
      vel = 0.86; preDelay = 0.0045 + Math.random() * 0.0020; bodyMul = 1.14; attackShelf = -2.4;
    } else if (o.isDrop) {
      vel = 0.80; preDelay = 0.0040 + Math.random() * 0.0020; bodyMul = 1.05; attackShelf = -2.0;
    }
    vel *= gJit;

    // Capture wood brush sound slightly before landing
    if (o.isCapture) {
      playNoiseBurst(now, 0.028, 1350 * pJit, 1.4, 0.11 * vel, 0);
    }
    // Promotion mid-air flip click
    if (o.isPromote) {
      playNoiseBurst(now + 0.012, 0.006, 3300 * pJit, 2.0, 0.18 * vel, -3);
    }

    const t0 = now + (o.isCapture ? 0.048 : (o.isPromote ? 0.032 : 0));
    const t1 = t0 + preDelay;

    // Layer 1A: Edge pre-click
    playNoiseBurst(t0, 0.0038, 3600 * pJit, 2.2 * qJit, 0.24 * vel, -3);

    // Layer 1B: Main crisp strike click
    playNoiseBurst(t1, 0.0095, 3100 * pJit, 1.7 * qJit, 0.90 * vel, attackShelf);

    // Layer 2: Tsuge piece hard wood modal resonances (3 modes)
    const piecePitch = (PIECE_PITCH[o.pieceType] || 1.0) * pJit;
    const modes = [
      { type: 'triangle', f0: 1540 * piecePitch, f1: 1390 * piecePitch, g: 0.26 * vel, d: 0.024 },
      { type: 'sine',     f0: 2420 * piecePitch, f1: 2420 * piecePitch, g: 0.15 * vel, d: 0.015 },
      { type: 'sine',     f0: 3880 * piecePitch, f1: 3880 * piecePitch, g: 0.065 * vel, d: 0.009 }
    ];
    for (const m of modes) {
      const osc = ctx.createOscillator();
      osc.type = m.type;
      osc.frequency.setValueAtTime(m.f0, t1);
      if (m.f1 !== m.f0) osc.frequency.exponentialRampToValueAtTime(m.f1, t1 + 0.008);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t1);
      g.gain.linearRampToValueAtTime(m.g, t1 + 0.0005);
      g.gain.exponentialRampToValueAtTime(0.0001, t1 + m.d);
      osc.connect(g);
      connectOut(g);
      osc.start(t1);
      osc.stop(t1 + m.d + 0.005);
    }

    // Layer 3: Hon-Kaya board sound-well (heso) cavity resonance depending on board position!
    const col = Number.isFinite(o.col) ? o.col : 4;
    const row = Number.isFinite(o.row) ? o.row : 4;
    const distNorm = Math.hypot(col - 4, row - 4) / 5.657; // 0 at center 5-5, 1 at corners
    const bodyGainScale = (1.16 - 0.32 * distNorm) * bodyMul;
    const bodyFreqScale = (0.95 + 0.12 * distNorm) * bodyPitchOverride * pJit;
    const bodyDecayScale = 1.15 - 0.28 * distNorm;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 110;
    connectOut(hp);

    // 3A: Cavity low-mid resonance
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(305 * bodyFreqScale, t1);
    bodyOsc.frequency.exponentialRampToValueAtTime(218 * bodyFreqScale, t1 + 0.014);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t1);
    bodyG.gain.linearRampToValueAtTime(0.40 * vel * bodyGainScale, t1 + 0.0012);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.105 * bodyDecayScale);
    bodyOsc.connect(bodyG);
    bodyG.connect(hp);
    bodyOsc.start(t1);
    bodyOsc.stop(t1 + 0.13 * bodyDecayScale);

    // 3B: Thick kaya wood mid-band resonance
    const woodSrc = ctx.createBufferSource();
    woodSrc.buffer = noiseBuf;
    const woodBp = ctx.createBiquadFilter();
    woodBp.type = 'bandpass';
    woodBp.frequency.value = 650 * bodyFreqScale;
    woodBp.Q.value = 4.2 * qJit;
    const woodG = ctx.createGain();
    woodG.gain.setValueAtTime(0.0001, t1);
    woodG.gain.linearRampToValueAtTime(0.52 * vel * bodyGainScale, t1 + 0.0008);
    woodG.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.055 * bodyDecayScale);
    woodSrc.connect(woodBp);
    woodBp.connect(woodG);
    woodG.connect(hp);
    woodSrc.start(t1, Math.random() * 0.3, 0.07);
  }

  function playEndgameBell() {
    if (!ensureContext()) return;
    const now = ctx.currentTime + 0.01;
    const freqs = [528, 1058, 1592];
    const gains = [0.14, 0.06, 0.025];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freqs[i];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gains[i], now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);
      osc.connect(g);
      connectOut(g);
      osc.start(now);
      osc.stop(now + 1.75);
    }
  }

  function playTick(urgent) {
    if (!ensureContext()) return;
    const now = ctx.currentTime + 0.005;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(urgent ? 980 : 740, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 640 : 520, now + 0.035);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(urgent ? 0.13 : 0.08, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(g);
    g.connect(masterComp);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  function setEnabled(v) { enabled = Boolean(v); }
  function isEnabled() { return enabled; }

  return { playMove, playEndgameBell, playTick, setEnabled, isEnabled };
})();
