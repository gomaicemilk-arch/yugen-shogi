'use strict';

/**
 * Layer 0: Procedural Hyuga Hon-Kaya (Tenchimasa) Shogi Board Renderer (Shogi Craftsman Spec).
 * - Authentic aspect ratio 1 : 1.095 (cellH = 1.095 * cellW)
 * - Deterministic fBM asymmetric spring/winter grain rings, silk fibers, ibota wax sheen
 * - 3-pass Tachimori raised black lacquer lines + 4 Hoshi stars
 * - Continuous end-grain 2.5D wood thickness skirt + subtle koga/foot shadow
 * Cached onto L0 canvas; only re-rendered on init / resize / flip.
 */
window.BoardRenderer = (function () {
  function hash2(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1442695041;
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function valueNoise2D(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi);
    const b = hash2(xi + 1, yi);
    const c = hash2(xi, yi + 1);
    const d = hash2(xi + 1, yi + 1);
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
  }

  function fbm2D(x, y, octaves) {
    let val = 0, amp = 0.5, freq = 1.0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += (valueNoise2D(x * freq, y * freq) * 2 - 1) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.02;
    }
    return val / norm;
  }

  function computeMetrics(availW, availH) {
    // Generous, bold board sizing so the Hon-Kaya board is the unmistakable centerpiece!
    // boardW = 9.760 * cellW, totalH = (9 * 1.085 + 2 * 0.42 + 0.36 + 0.06) * cellW = 11.025 * cellW
    const cwFromW = availW / 9.76;
    const cwFromH = availH / 11.03;
    const cellW = Math.max(30, Math.min(116, Math.floor(Math.min(cwFromW, cwFromH))));
    const cellH = cellW * 1.085;
    const padX = 0.380 * cellW;
    const padY = 0.420 * cellW;
    const gridW = 9 * cellW;
    const gridH = 9 * cellH;
    const boardW = Math.round(gridW + 2 * padX);
    const boardH = Math.round(gridH + 2 * padY);
    const frontThickness = Math.round(0.360 * cellW);
    const totalH = boardH + frontThickness + Math.round(0.06 * cellW);
    return { cellW, cellH, padX, padY, gridW, gridH, boardW, boardH, frontThickness, totalH };
  }

  function renderBoard(canvas, metrics, flipped) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(metrics.boardW * dpr);
    canvas.height = Math.round(metrics.totalH * dpr);
    canvas.style.width = metrics.boardW + 'px';
    canvas.style.height = metrics.totalH + 'px';

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, metrics.boardW, metrics.totalH);

    const { cellW, cellH, padX, padY, boardW, boardH, frontThickness } = metrics;

    // 1. Procedural Hon-Kaya Tenchimasa grain onto ImageData (rendered at 1x CSS px for instant startup, crisp scaled)
    const texCanvas = document.createElement('canvas');
    texCanvas.width = boardW;
    texCanvas.height = boardH + frontThickness;
    const tctx = texCanvas.getContext('2d');
    const img = tctx.createImageData(boardW, boardH + frontThickness);
    const data = img.data;
    const ringCount = 165.0;

    // Precompute bottom edge ringPhase for continuous end-grain wood skirt!
    const bottomPhase = new Float32Array(boardW);

    for (let y = 0; y < boardH; y++) {
      const v = y / boardH;
      const vSin = Math.sin(v * Math.PI * 1.25);
      for (let x = 0; x < boardW; x++) {
        const u = x / boardW;
        const warp = 0.0042 * fbm2D(u * 2.1, v * 1.3, 3) + 0.0014 * Math.sin(v * Math.PI * 1.25 + u * 4.2);
        const densityDrift = 2.35 * fbm2D(u * 5.2, 0.37, 2);
        const ringPhase = (u + warp) * ringCount + densityDrift;
        if (y === boardH - 1) bottomPhase[x] = ringPhase;

        const frac = ringPhase - Math.floor(ringPhase);
        const sinF = Math.sin(frac * Math.PI);
        const s2 = sinF * sinF;
        const winterLine = s2 * s2 * s2 * sinF; // sin^7
        const densityRamp = smoothstep(0.58, 0.94, frac) * 0.32;
        const grain = Math.min(1.0, winterLine * 0.72 + densityRamp);

        const macroTone = fbm2D(u * 4.2, v * 0.55, 2) * 0.5 + 0.5;
        const silkFiber = fbm2D(u * 240.0, v * 16.0, 2);
        const microRay = fbm2D(u * 20.0, v * 120.0, 1);

        const tBase = macroTone * 0.62 + (u * 0.24 + v * 0.34) * 0.38;
        let r = 228 + (208 - 228) * tBase;
        let g = 186 + (155 - 186) * tBase;
        let b = 113 + (76 - 113) * tBase;

        const gMix = grain * 0.30;
        r = r + (157 - r) * gMix;
        g = g + (102 - g) * gMix;
        b = b + (34 - b) * gMix;

        const delta = silkFiber * 4.2 + microRay * 2.4 + vSin * 1.2;
        const idx = (y * boardW + x) * 4;
        data[idx]     = Math.max(0, Math.min(255, r + delta));
        data[idx + 1] = Math.max(0, Math.min(255, g + delta * 0.88));
        data[idx + 2] = Math.max(0, Math.min(255, b + delta * 0.65));
        data[idx + 3] = 255;
      }
    }

    // 2. Continuous 2.5D end-grain (Koguchi) wood thickness skirt
    for (let dy = 0; dy < frontThickness; dy++) {
      const yRel = dy / Math.max(1, frontThickness);
      const y = boardH + dy;
      const shade = 1.0 - yRel * 0.38;
      for (let x = 0; x < boardW; x++) {
        const u = x / boardW;
        const phase = bottomPhase[x] + (u - 0.5) * yRel * 2.4;
        const frac = phase - Math.floor(phase);
        const s = Math.sin(frac * Math.PI);
        const ring = Math.pow(s, 6) * 0.65;

        let r = (158 * shade) - ring * 38;
        let g = (108 * shade) - ring * 28;
        let b = (44 * shade) - ring * 14;
        const idx = (y * boardW + x) * 4;
        data[idx]     = Math.max(0, Math.min(255, r));
        data[idx + 1] = Math.max(0, Math.min(255, g));
        data[idx + 2] = Math.max(0, Math.min(255, b));
        data[idx + 3] = 255;
      }
    }
    tctx.putImageData(img, 0, 0);

    // Subtle under-board shadow suggesting traditional feet
    ctx.fillStyle = '#1B0F06';
    ctx.fillRect(boardW * 0.03, boardH + frontThickness - 1, boardW * 0.94, Math.round(0.08 * cellW));

    // Draw procedural kaya board
    ctx.drawImage(texCanvas, 0, 0);

    // 3. Ibota Wax satin gloss + subtle perimeter vignette
    const gloss = ctx.createRadialGradient(
      boardW * 0.30, boardH * 0.24, 0,
      boardW * 0.30, boardH * 0.24, boardW * 0.85
    );
    gloss.addColorStop(0.00, 'rgba(255, 248, 224, 0.17)');
    gloss.addColorStop(0.48, 'rgba(255, 242, 202, 0.05)');
    gloss.addColorStop(1.00, 'rgba(255, 242, 202, 0.00)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, boardW, boardH);

    const vig = ctx.createRadialGradient(
      boardW * 0.5, boardH * 0.5, boardW * 0.35,
      boardW * 0.5, boardH * 0.5, boardW * 0.72
    );
    vig.addColorStop(0, 'rgba(88, 50, 14, 0.0)');
    vig.addColorStop(1, 'rgba(88, 50, 14, 0.13)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, boardW, boardH);

    // Top-surface micro-bevel edges + front ridge highlight
    ctx.strokeStyle = 'rgba(255, 243, 210, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0.75, boardH - 0.75);
    ctx.lineTo(0.75, 0.75);
    ctx.lineTo(boardW - 0.75, 0.75);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(86, 48, 14, 0.36)';
    ctx.beginPath();
    ctx.moveTo(boardW - 0.75, 0.75);
    ctx.lineTo(boardW - 0.75, boardH - 0.75);
    ctx.lineTo(0.75, boardH - 0.75);
    ctx.stroke();

    ctx.fillStyle = 'rgba(246, 214, 154, 0.38)';
    ctx.fillRect(0, boardH, boardW, 1.3);

    // 4. 3-Pass Tachimori raised black lacquer grid lines
    const lineW = Math.max(1.3, 0.027 * cellW);
    const outerW = lineW * 1.18;

    const drawGridPass = (ox, oy, color, widthScale) => {
      ctx.strokeStyle = color;
      ctx.lineCap = 'square';
      for (let i = 0; i <= 9; i++) {
        const w = (i === 0 || i === 9 ? outerW : lineW) * widthScale;
        ctx.lineWidth = w;
        const x = padX + i * cellW + ox;
        ctx.beginPath();
        ctx.moveTo(x, padY + oy);
        ctx.lineTo(x, padY + 9 * cellH + oy);
        ctx.stroke();

        const y = padY + i * cellH + oy;
        ctx.beginPath();
        ctx.moveTo(padX + ox, y);
        ctx.lineTo(padX + 9 * cellW + ox, y);
        ctx.stroke();
      }
    };

    drawGridPass(0.55, 0.75, 'rgba(42, 22, 6, 0.24)', 1.0);
    drawGridPass(0, 0, '#16120F', 1.0);
    drawGridPass(-0.35, -0.35, 'rgba(255, 244, 220, 0.14)', 0.28);

    // 5. Four Hoshi (stars) at (3,3), (6,3), (3,6), (6,6)
    const starR = 0.053 * cellW;
    const starPts = [[3, 3], [6, 3], [3, 6], [6, 6]];
    for (const [ix, iy] of starPts) {
      const sx = padX + ix * cellW;
      const sy = padY + iy * cellH;
      ctx.fillStyle = 'rgba(42, 22, 6, 0.26)';
      ctx.beginPath(); ctx.arc(sx + 0.5, sy + 0.7, starR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#16120F';
      ctx.beginPath(); ctx.arc(sx, sy, starR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 245, 225, 0.24)';
      ctx.beginPath(); ctx.arc(sx - starR * 0.28, sy - starR * 0.28, starR * 0.26, 0, Math.PI * 2); ctx.fill();
    }

    // 6. Crisp Sumi-ink File & Rank Coordinates
    const fontSize = Math.max(11, Math.round(0.24 * cellW));
    ctx.font = `700 ${fontSize}px "Yu Mincho", "BIZ UDPMincho", "MS PMincho", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(32, 20, 10, 0.86)';
    ctx.shadowColor = 'rgba(255, 244, 214, 0.34)';
    ctx.shadowOffsetY = 0.6;

    const files = flipped ? ['1', '2', '3', '4', '5', '6', '7', '8', '9'] : ['9', '8', '7', '6', '5', '4', '3', '2', '1'];
    const ranks = flipped ? ['九', '八', '七', '六', '五', '四', '三', '二', '一'] : ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
    for (let c = 0; c < 9; c++) {
      ctx.fillText(files[c], padX + (c + 0.5) * cellW, padY * 0.52);
    }
    for (let r = 0; r < 9; r++) {
      ctx.fillText(ranks[r], boardW - padX * 0.48, padY + (r + 0.5) * cellH);
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetY = 0;
  }

  return { computeMetrics, renderBoard };
})();
