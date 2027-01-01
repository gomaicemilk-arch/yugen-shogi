'use strict';

/**
 * 幽玄将棋 — Original Procedural BGM Engine (Web Audio Lookahead Sequencer, 0 KB assets)
 * Provides switchable built-in BGM tracks synthesized in real time:
 *  1. 'korobeiniki' — Wa-Modern Arrangement of Russian Folk Song "Korobeiniki" (Public Domain / Classic Tetris melody)
 *                     played on Shamisen/Koto plucked lead + crisp chiptune counter + bass + Japanese percussion!
 *  2. 'yugen'       — Original "Yugen Gekka" (幽玄・月下) meditative Japanese Miyako-bushi koto & shakuhachi-pad theme
 *  3. 'kessen'      — Original "Kessen Homura" (決戦・焔) energetic shamisen & taiko endgame battle theme
 *  4. 'off'         — BGM muted
 */
window.ShogiBgm = (function () {
  let track = 'korobeiniki'; // Default ready track (starts cleanly on first user interaction or toggle)
  let enabled = false;       // Starts OFF or auto-starts if user previously enabled it (Wait: let's default ON with gentle volume after first gesture!)
  let volume = 0.28;

  // Default to enabled=true so user hears the requested BGM right after first tap/click, with easy 1-tap toggle!
  enabled = true;

  try {
    const saved = JSON.parse(localStorage.getItem('yugen_audio_bgm') || '{}');
    if (typeof saved.enabled === 'boolean') enabled = saved.enabled;
    if (typeof saved.track === 'string' && ['korobeiniki', 'yugen', 'kessen', 'off'].includes(saved.track)) {
      track = saved.track;
    }
    if (typeof saved.volume === 'number' && Number.isFinite(saved.volume)) {
      volume = Math.max(0, Math.min(1, saved.volume));
    }
  } catch (_) {}

  function saveSettings() {
    try {
      localStorage.setItem('yugen_audio_bgm', JSON.stringify({ enabled, track, volume }));
    } catch (_) {}
  }

  let ctx = null;
  let bgmGain = null;
  let noiseBuf = null;
  let timerId = null;
  let nextStepTime = 0;
  let stepIndex = 0;
  let isPlaying = false;

  // MIDI note number to Hz
  function midiToHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function ensureAudio() {
    if (!ctx) {
      if (window.ShogiAudio && typeof window.ShogiAudio.getContext === 'function') {
        ctx = window.ShogiAudio.getContext();
      } else {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ctx = new AC();
      }
      if (!ctx) return false;

      bgmGain = ctx.createGain();
      bgmGain.gain.value = (enabled && track !== 'off') ? volume : 0;
      bgmGain.connect(ctx.destination);

      const sr = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, Math.floor(sr * 0.2), sr);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  }

  // === Instrument Voices (100% Procedural) ===
  function playShamisenKoto(time, midi, dur, gainVal, bright) {
    const f = midiToHz(midi);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(f, time);
    osc2.frequency.setValueAtTime(f * 2.002, time); // slight detuned harmonic for plucked string shimmer

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(bright ? 4200 : 2800, time);
    flt.frequency.exponentialRampToValueAtTime(Math.max(420, f * 1.4), time + Math.min(dur, 0.28));
    flt.Q.value = 1.6;

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.value = 0.78;
    g2.gain.value = bright ? 0.24 : 0.14;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.006);
    env.gain.exponentialRampToValueAtTime(gainVal * 0.28, time + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc1.connect(g1); g1.connect(flt);
    osc2.connect(g2); g2.connect(flt);
    flt.connect(env);
    env.connect(bgmGain);

    osc1.start(time); osc2.start(time);
    osc1.stop(time + dur + 0.02); osc2.stop(time + dur + 0.02);
  }

  function playWarmBass(time, midi, dur, gainVal) {
    const f = midiToHz(midi);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, time);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 520;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(flt);
    flt.connect(env);
    env.connect(bgmGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  function playShakuhachiPad(time, midi, dur, gainVal) {
    const f = midiToHz(midi);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 0.985, time);
    osc.frequency.linearRampToValueAtTime(f, time + 0.09);

    // Gentle breath vibrato
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    lfo.frequency.value = 5.2;
    lfoG.gain.value = f * 0.008;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + Math.min(0.18, dur * 0.35));
    env.gain.linearRampToValueAtTime(gainVal * 0.72, time + dur * 0.75);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(env);
    env.connect(bgmGain);
    osc.start(time); lfo.start(time);
    osc.stop(time + dur + 0.03); lfo.stop(time + dur + 0.03);
  }

  function playPerc(time, kind, gainVal) {
    if (kind === 'taiko') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(128, time);
      osc.frequency.exponentialRampToValueAtTime(52, time + 0.09);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gainVal, time + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.19);
      osc.connect(env);
      env.connect(bgmGain);
      osc.start(time);
      osc.stop(time + 0.22);
    } else if (kind === 'ka') {
      // Crisp rim / hyoshigi light tap
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2800;
      bp.Q.value = 3.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gainVal, time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
      src.connect(bp); bp.connect(env); env.connect(bgmGain);
      src.start(time, 0, 0.045);
    } else if (kind === 'tsuzumi') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, time);
      osc.frequency.exponentialRampToValueAtTime(160, time + 0.07);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gainVal, time + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
      osc.connect(env); env.connect(bgmGain);
      osc.start(time); osc.stop(time + 0.13);
    }
  }

  // === Track 1: Korobeiniki (Russian Folk Song / Classic Tetris Theme) — Wa-Modern Shamisen & Koto Arrangement ===
  // 8th-note grid, BPM 138 (1 step = ~0.217s), 128 steps = 16 bars (Full A + A' + B sections!)
  // MIDI notes: E5=76, B4=71, C5=72, D5=74, A4=69, F5=77, G5=79, A5=81, G#4=68, E4=64
  const KOROBEINIKI = (function () {
    const _ = null;
    // Section A (64 eighth-note steps, repeated twice with counter-harmony on pass 2)
    const leadA = [
      // Bar 1: E5(2) B4(1) C5(1) D5(2) C5(1) B4(1)
      [76, 2], _, [71, 1], [72, 1], [74, 2], _, [72, 1], [71, 1],
      // Bar 2: A4(2) A4(1) C5(1) E5(2) D5(1) C5(1)
      [69, 2], _, [69, 1], [72, 1], [76, 2], _, [74, 1], [72, 1],
      // Bar 3: B4(3) C5(1) D5(2) E5(2)
      [71, 3], _, _, [72, 1], [74, 2], _, [76, 2], _,
      // Bar 4: C5(2) A4(2) A4(4)
      [72, 2], _, [69, 2], _, [69, 3], _, _, _,
      // Bar 5: _(1) D5(2) F5(1) A5(2) G5(1) F5(1)
      _, [74, 2], _, [77, 1], [81, 2], _, [79, 1], [77, 1],
      // Bar 6: E5(3) C5(1) E5(2) D5(1) C5(1)
      [76, 3], _, _, [72, 1], [76, 2], _, [74, 1], [72, 1],
      // Bar 7: B4(2) B4(1) C5(1) D5(2) E5(2)
      [71, 2], _, [71, 1], [72, 1], [74, 2], _, [76, 2], _,
      // Bar 8: C5(2) A4(2) A4(4)
      [72, 2], _, [69, 2], _, [69, 3], _, _, _
    ];

    // Section B (64 eighth-note steps — stately melodic contrast in Japanese style)
    const leadB = [
      // Bar 9: E5(4) C5(4)
      [76, 4], _, _, _, [72, 4], _, _, _,
      // Bar 10: D5(4) B4(4)
      [74, 4], _, _, _, [71, 4], _, _, _,
      // Bar 11: C5(4) A4(4)
      [72, 4], _, _, _, [69, 4], _, _, _,
      // Bar 12: G#4(4) B4(4)
      [68, 4], _, _, _, [71, 3], _, _, _,
      // Bar 13: E5(4) C5(4)
      [76, 4], _, _, _, [72, 4], _, _, _,
      // Bar 14: D5(4) B4(4)
      [74, 4], _, _, _, [71, 4], _, _, _,
      // Bar 15: C5(2) E5(2) A5(4)
      [72, 2], _, [76, 2], _, [81, 4], _, _, _,
      // Bar 16: G#5(6) _(2)
      [80, 6], _, _, _, _, _, _, _
    ];

    const bassA = [
      // Bar 1 (E7): E2 E3 E2 E3 ...
      40, 52, 40, 52, 40, 52, 40, 52,
      // Bar 2 (Am): A2 A3 ...
      45, 57, 45, 57, 45, 57, 45, 57,
      // Bar 3 (E7): G#2 E3 E2 E3
      44, 52, 40, 52, 44, 52, 40, 52,
      // Bar 4 (Am): A2 E3 A2 B2 C3
      45, 52, 45, 52, 45, 47, 48, 52,
      // Bar 5 (Dm): D3 A3 D3 A3
      50, 57, 50, 57, 50, 57, 50, 57,
      // Bar 6 (Am): C3 A3 C3 A3
      48, 57, 48, 57, 45, 52, 45, 52,
      // Bar 7 (E7): B2 E3 G#2 E3
      47, 52, 44, 52, 40, 52, 44, 52,
      // Bar 8 (Am): A2 E3 A2 _
      45, 52, 45, 52, 45, 57, 45, _
    ];

    const bassB = [
      45, 52, 57, 52, 45, 52, 57, 52,
      40, 47, 52, 47, 40, 47, 52, 47,
      45, 52, 57, 52, 45, 52, 57, 52,
      40, 44, 47, 52, 40, 44, 47, 52,
      45, 52, 57, 52, 45, 52, 57, 52,
      40, 47, 52, 47, 40, 47, 52, 47,
      45, 52, 57, 52, 50, 57, 62, 57,
      40, 44, 47, 52, 56, 52, 47, 44
    ];

    const lead = leadA.concat(leadA, leadB);
    const bass = bassA.concat(bassA, bassB);

    return {
      bpm: 136,
      stepSubdiv: 2, // 8th notes
      length: lead.length,
      playStep(idx, time, stepDur) {
        const l = lead[idx];
        const b = bass[idx];
        const isSecondA = idx >= 64 && idx < 128;
        const isB = idx >= 128;

        if (l) {
          const [midi, beats] = l;
          const dur = beats * stepDur * 0.94;
          playShamisenKoto(time, midi, dur, 0.36, !isB);
          // Add airy koto/shakuhachi harmony on Section B & 2nd pass of A
          if (isB) {
            playShakuhachiPad(time, midi - 12, dur * 1.05, 0.16);
          } else if (isSecondA && beats >= 2) {
            playShamisenKoto(time, midi - 12, dur * 0.85, 0.14, false);
          }
        }
        if (b) {
          playWarmBass(time, b, stepDur * 0.88, 0.24);
        }
        // Subtle Japanese percussion groove (Taiko on 1 & 5, crisp Ka on offbeats)
        const barPos = idx % 8;
        if (barPos === 0 || barPos === 4) {
          playPerc(time, 'taiko', isB ? 0.20 : 0.26);
        } else if (barPos === 2 || barPos === 6) {
          playPerc(time, 'ka', 0.11);
        } else if (!isB && barPos === 7 && (idx % 16 === 15)) {
          playPerc(time, 'tsuzumi', 0.14);
        }
      }
    };
  })();

  // === Track 2: Original "Yugen Gekka" (幽玄・月下) — Serene Traditional Koto & Shakuhachi ===
  // Miyako-bushi scale in D: D(62), Eb(63), G(67), A(69), Bb(70), D5(74), Eb5(75), G5(79), A5(81)
  const YUGEN = (function () {
    const _ = null;
    const kotoArp = [
      62, 69, 74, 69,  63, 70, 75, 70,  67, 74, 79, 74,  69, 74, 79, 81,
      74, 69, 67, 63,  62, 69, 74, 69,  67, 70, 74, 70,  69, 67, 63, 62,
      62, 67, 74, 79,  75, 74, 70, 67,  69, 74, 79, 81,  79, 74, 69, 67,
      63, 67, 70, 74,  70, 67, 63, 62,  62, 69, 74, 69,  62, _,  69, _
    ];
    const flute = [
      [74, 6], _, _, _, _, _, [75, 2], _,
      [74, 4], _, _, _, [69, 4], _, _, _,
      [79, 6], _, _, _, _, _, [81, 2], _,
      [79, 4], _, _, _, [74, 4], _, _, _,
      [75, 4], _, _, _, [74, 4], _, _, _,
      [70, 4], _, _, _, [69, 4], _, _, _,
      [67, 4], _, _, _, [69, 4], _, _, _,
      [74, 6], _, _, _, _, _, _, _
    ];
    const bass = [
      38, _, _, _, _, _, _, _,  39, _, _, _, _, _, _, _,
      43, _, _, _, _, _, _, _,  45, _, _, _, _, _, _, _,
      38, _, _, _, _, _, _, _,  43, _, _, _, _, _, _, _,
      39, _, _, _, 43, _, _, _, 38, _, _, _, _, _, _, _
    ];

    return {
      bpm: 86,
      stepSubdiv: 2,
      length: kotoArp.length,
      playStep(idx, time, stepDur) {
        const k = kotoArp[idx];
        const f = flute[idx];
        const b = bass[idx];
        if (k) playShamisenKoto(time, k, stepDur * 1.9, 0.22, false);
        if (f) playShakuhachiPad(time, f[0], f[1] * stepDur * 0.96, 0.24);
        if (b) playWarmBass(time, b, stepDur * 4.5, 0.22);
        if (idx % 16 === 0) playPerc(time, 'tsuzumi', 0.14);
        if (idx % 16 === 10) playPerc(time, 'ka', 0.06);
      }
    };
  })();

  // === Track 3: Original "Kessen Homura" (決戦・焔) — Dynamic Shamisen & Taiko Battle ===
  const KESSEN = (function () {
    const _ = null;
    // Energetic Yo/In hybrid scale in E minor: E(64), G(67), A(69), B(71), D(74), E5(76), F#5(78), G5(79)
    const riff = [
      [64, 1], [64, 1], [71, 1], [69, 1], [67, 2], _, [69, 1], [71, 1],
      [74, 2], _, [71, 1], [69, 1], [67, 2], _, [64, 2], _,
      [64, 1], [64, 1], [76, 1], [74, 1], [71, 2], _, [69, 1], [71, 1],
      [74, 2], _, [76, 2], _, [79, 3], _, _, _,
      [76, 2], _, [74, 1], [71, 1], [69, 2], _, [71, 1], [74, 1],
      [76, 2], _, [71, 2], _, [69, 2], _, [67, 2], _,
      [69, 1], [71, 1], [74, 2], _, [71, 1], [69, 1], [67, 1], [64, 1],
      [71, 2], _, [69, 2], _, [64, 3], _, _, _
    ];
    const bass = [
      40, _, 40, 47, 40, _, 43, 45,  47, _, 47, 45, 43, _, 40, _,
      40, _, 40, 47, 43, _, 45, 47,  50, _, 52, _, 47, _, 45, 43,
      40, _, 47, _, 45, _, 47, 50,   52, _, 47, _, 45, _, 43, _,
      45, 47, 50, _, 47, 45, 43, 40, 47, _, 45, _, 40, _, 40, _
    ];

    return {
      bpm: 148,
      stepSubdiv: 2,
      length: riff.length,
      playStep(idx, time, stepDur) {
        const r = riff[idx];
        const b = bass[idx];
        if (r) playShamisenKoto(time, r[0], r[1] * stepDur * 0.92, 0.34, true);
        if (b) playWarmBass(time, b, stepDur * 0.9, 0.28);
        const p = idx % 8;
        if (p === 0 || p === 3 || p === 4) playPerc(time, 'taiko', 0.28);
        if (p === 2 || p === 6) playPerc(time, 'ka', 0.14);
        if (p === 7) playPerc(time, 'tsuzumi', 0.15);
      }
    };
  })();

  const TRACKS = {
    korobeiniki: { name: 'コロブチカ (和風アレンジ)', data: KOROBEINIKI },
    yugen:       { name: '幽玄・月下 (オリジナル)', data: YUGEN },
    kessen:      { name: '決戦・焔 (オリジナル)', data: KESSEN },
    off:         { name: 'BGM OFF', data: null }
  };

  function getActiveTrackData() {
    const t = TRACKS[track];
    return t ? t.data : null;
  }

  function schedulerTick() {
    if (!isPlaying || !ctx || ctx.state !== 'running') return;
    const td = getActiveTrackData();
    if (!td) { stop(); return; }

    const stepDur = 60 / td.bpm / td.stepSubdiv;
    const lookahead = 0.14; // 140ms lookahead for rock-solid timing on mobile

    // Prevent runaway catch-up if tab was backgrounded
    if (nextStepTime < ctx.currentTime - 0.5) {
      nextStepTime = ctx.currentTime + 0.05;
    }

    while (nextStepTime < ctx.currentTime + lookahead) {
      td.playStep(stepIndex % td.length, nextStepTime, stepDur);
      nextStepTime += stepDur;
      stepIndex = (stepIndex + 1) % td.length;
    }
  }

  function start() {
    if (!enabled || track === 'off') return;
    if (!ensureAudio()) return;
    if (bgmGain) {
      bgmGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    }
    if (isPlaying) return;
    isPlaying = true;
    nextStepTime = ctx.currentTime + 0.06;
    if (timerId) clearInterval(timerId);
    timerId = setInterval(schedulerTick, 40);
  }

  function stop() {
    isPlaying = false;
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (bgmGain && ctx) {
      bgmGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    }
  }

  function setTrack(newTrack) {
    if (!TRACKS[newTrack]) return;
    track = newTrack;
    if (track === 'off') {
      enabled = false;
      stop();
    } else {
      enabled = true;
      stepIndex = 0;
      if (isPlaying && ctx) {
        nextStepTime = ctx.currentTime + 0.06;
        if (bgmGain) bgmGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
      } else {
        start();
      }
    }
    saveSettings();
  }

  function getTrack() { return enabled ? track : 'off'; }

  function setEnabled(v) {
    enabled = Boolean(v);
    if (enabled && track === 'off') track = 'korobeiniki';
    if (enabled) start();
    else stop();
    saveSettings();
  }

  function isEnabled() { return enabled && track !== 'off'; }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (bgmGain && ctx && isEnabled()) {
      bgmGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.03);
    }
    saveSettings();
  }

  function getVolume() { return volume; }

  // Auto-start cleanly on first user interaction if enabled
  function handleFirstGesture() {
    if (enabled && track !== 'off') {
      if (window.ShogiAudio && typeof window.ShogiAudio.unlock === 'function') {
        window.ShogiAudio.unlock();
      }
      setTimeout(() => {
        if (enabled && track !== 'off') start();
      }, 30);
    }
  }

  ['pointerdown', 'touchstart', 'keydown'].forEach((evName) => {
    window.addEventListener(evName, handleFirstGesture, { once: true, passive: true });
  });

  // Pause BGM gracefully when tab/app is hidden on smartphone, resume when visible
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (isPlaying) stop();
    } else if (enabled && track !== 'off' && ctx && ctx.state === 'running') {
      start();
    }
  });

  return {
    TRACKS,
    start,
    stop,
    setTrack,
    getTrack,
    setEnabled,
    isEnabled,
    setVolume,
    getVolume
  };
})();
