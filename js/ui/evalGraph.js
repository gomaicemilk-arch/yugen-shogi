'use strict';

/**
 * Interactive Advantage History Graph (click / scrub to jump to any ply).
 */
window.EvalGraph = (function () {
  function draw(canvas, evals, currentPly, reviewMap) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(50, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle lacquer background & 0-line
    ctx.fillStyle = '#100D0B';
    ctx.fillRect(0, 0, w, h);
    const midY = h / 2;

    ctx.strokeStyle = 'rgba(201, 162, 75, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    if (!evals || evals.length === 0) return;

    const maxX = Math.max(1, evals.length - 1);
    const toY = (cp) => {
      const wr = 1 / (1 + Math.exp(-Math.max(-2500, Math.min(2500, cp || 0)) / 500));
      return h - (wr * (h - 10) + 5);
    };
    const toX = (i) => (evals.length === 1 ? w / 2 : 6 + (i / maxX) * (w - 12));

    // Area fill
    ctx.beginPath();
    ctx.moveTo(toX(0), midY);
    for (let i = 0; i < evals.length; i++) ctx.lineTo(toX(i), toY(evals[i]));
    ctx.lineTo(toX(evals.length - 1), midY);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(244, 217, 140, 0.36)');
    grad.addColorStop(0.5, 'rgba(201, 162, 75, 0.08)');
    grad.addColorStop(1, 'rgba(168, 36, 28, 0.34)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Gold polyline
    ctx.strokeStyle = '#E8C56E';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (let i = 0; i < evals.length; i++) {
      const x = toX(i), y = toY(evals[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Highlight blunder / mistake / brilliant markers from post-game review
    if (reviewMap) {
      for (let i = 1; i < evals.length; i++) {
        const rv = reviewMap[i];
        if (!rv) continue;
        if (rv.grade === 'blunder' || rv.grade === 'mistake' || rv.grade === 'brilliant') {
          ctx.fillStyle = rv.grade === 'blunder' ? '#E84236' : (rv.grade === 'mistake' ? '#F09436' : '#5FD3A2');
          ctx.beginPath();
          ctx.arc(toX(i), toY(evals[i]), rv.grade === 'blunder' ? 3.5 : 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Highlight current ply vertical gold cursor
    const cx = toX(Math.min(currentPly, evals.length - 1));
    const cy = toY(evals[Math.min(currentPly, evals.length - 1)]);
    ctx.strokeStyle = 'rgba(244, 217, 140, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();

    ctx.fillStyle = '#FFF2C8';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function bindScrub(canvas, getLen, onSelectPly) {
    let dragging = false;
    const pick = (ev) => {
      const len = getLen();
      if (len <= 1) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
      const idx = Math.round(((x - 6) / Math.max(1, rect.width - 12)) * (len - 1));
      onSelectPly(Math.max(0, Math.min(len - 1, idx)));
    };
    canvas.addEventListener('mousedown', (e) => { dragging = true; pick(e); });
    window.addEventListener('mousemove', (e) => { if (dragging) pick(e); });
    window.addEventListener('mouseup', () => { dragging = false; });
  }

  return { draw, bindScrub };
})();
