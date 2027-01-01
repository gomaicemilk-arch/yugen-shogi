'use strict';

/**
 * Layer 4: Gold-Leaf Landing Particles, Golden Ink Ripples, and Brush Calligraphy Cut-Ins.
 * Supports intensity modes: 'full' (雅), 'subtle' (控えめ), 'off' (OFF).
 */
window.VfxCutin = (function () {
  let fxMode = 'off'; // Default OFF per user preference (no flashy cut-ins)
  const particles = [];
  const ripples = [];
  let rafId = null;
  let canvasRef = null;
  let metricsRef = null;
  let cutinTimer = null;

  function setMode(m) { fxMode = m; }
  function getMode() { return fxMode; }

  function bindCanvas(canvas, metrics) {
    canvasRef = canvas;
    metricsRef = metrics;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(metrics.boardW * dpr);
    canvas.height = Math.round(metrics.totalH * dpr);
    canvas.style.width = metrics.boardW + 'px';
    canvas.style.height = metrics.totalH + 'px';
  }

  function spawnLandingImpact(x, y, isStrong) {
    if (fxMode === 'off' || !canvasRef) return;
    ripples.push({
      x, y,
      r0: 8,
      r1: isStrong ? 52 : 38,
      t: 0,
      dur: isStrong ? 380 : 300,
      color: isStrong ? '214, 58, 47' : '244, 217, 140'
    });

    const count = fxMode === 'subtle' ? 5 : (isStrong ? 16 : 10);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = (isStrong ? 1.8 : 1.2) + Math.random() * 1.9;
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.5,
        size: 1.8 + Math.random() * 2.4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.22,
        t: 0,
        dur: 340 + Math.random() * 180,
        gold: !isStrong || i % 3 !== 0
      });
    }
    ensureLoop();
  }

  function ensureLoop() {
    if (rafId) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(40, now - last);
      last = now;
      if (!canvasRef || !metricsRef) { rafId = null; return; }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = canvasRef.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, metricsRef.boardW, metricsRef.totalH);

      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.t += dt;
        const p = rp.t / rp.dur;
        if (p >= 1) { ripples.splice(i, 1); continue; }
        const ease = 1 - Math.pow(1 - p, 3);
        const r = rp.r0 + (rp.r1 - rp.r0) * ease;
        ctx.strokeStyle = `rgba(${rp.color}, ${((1 - p) * 0.65).toFixed(3)})`;
        ctx.lineWidth = 1.6 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.t += dt;
        const p = pt.t / pt.dur;
        if (p >= 1) { particles.splice(i, 1); continue; }
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vx *= 0.96;
        pt.vy = pt.vy * 0.96 + 0.04;
        pt.rot += pt.vrot;

        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.globalAlpha = Math.max(0, 1 - p * p);
        ctx.fillStyle = pt.gold ? '#F4D98C' : '#D63A2F';
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.72);
        ctx.restore();
      }

      if (ripples.length > 0 || particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  function showCutin(text, seal, isDanger, durationMs) {
    if (fxMode === 'off') return;
    if (fxMode === 'subtle' && text === '成') return;
    const banner = document.getElementById('cutin-banner');
    const txtEl = document.getElementById('cutin-text');
    const sealEl = document.getElementById('cutin-seal');
    if (!banner || !txtEl || !sealEl) return;

    txtEl.textContent = text;
    sealEl.textContent = seal || '勝負';
    banner.style.setProperty('--cutin-dur', (durationMs || 760) + 'ms');
    banner.classList.remove('show', 'danger');
    if (isDanger) banner.classList.add('danger');
    void banner.offsetWidth; // trigger reflow for animation replay
    banner.classList.add('show');

    if (cutinTimer) clearTimeout(cutinTimer);
    cutinTimer = setTimeout(() => banner.classList.remove('show'), (durationMs || 760) + 40);
  }

  return { setMode, getMode, bindCanvas, spawnLandingImpact, showCutin };
})();
