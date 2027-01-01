'use strict';

/**
 * Layer 2: Mikurajima Tsuge Moriage Shogi Pieces Sprite Atlas & 4-Phase Snap Animator (Craftsman Spec).
 * - Authentic size ratios per piece type (King 1.000 down to Pawn 0.836 x 0.799)
 * - Rounded-corner pentagon with realistic wedge thickness difference (Sente thick base vs Gote V-bevel)
 * - Unified top-left lighting regardless of piece orientation
 * - Subtle Tsuge grain & Torafu + 3-pass Moriage lacquer lettering (Sente 王将 / Gote 玉将, promoted vermilion #AF2118)
 * - Supports 2-char (二字駒) and 1-char (一字駒) toggle!
 */
window.PieceAtlas = (function () {
  const RATIOS = {
    K: { h: 1.000, w: 1.000, t: 1.000 },
    R: { h: 0.962, w: 0.964, t: 0.936 },
    B: { h: 0.962, w: 0.964, t: 0.936 },
    G: { h: 0.925, w: 0.928, t: 0.894 },
    S: { h: 0.925, w: 0.928, t: 0.894 },
    N: { h: 0.887, w: 0.878, t: 0.830 },
    L: { h: 0.874, w: 0.835, t: 0.798 },
    P: { h: 0.836, w: 0.799, t: 0.745 }
  };

  const LABELS_2 = {
    K_b: ['王', '将'], K_w: ['玉', '将'],
    R: ['飛', '車'], B: ['角', '行'], G: ['金', '将'], S: ['銀', '将'],
    N: ['桂', '馬'], L: ['香', '車'], P: ['歩', '兵']
  };
  const LABELS_1 = {
    K_b: '王', K_w: '玉', R: '飛', B: '角', G: '金', S: '銀', N: '桂', L: '香', P: '歩'
  };
  const PROMOTED_LABELS = {
    R: '龍', B: '馬', S: '全', N: '圭', L: '杏', P: 'と'
  };

  let cache = new Map();
  let cachedCellW = 0;
  let cachedLetterMode = 2; // 2 = 二字駒, 1 = 一字駒
  let cachedDpr = 1;

  function clearCache() {
    cache.clear();
  }

  function traceRoundedPentagon(ctx, pts, radii) {
    ctx.beginPath();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const r = radii[i];
      const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y) || 1;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const pA = [curr[0] + (v1x / l1) * r, curr[1] + (v1y / l1) * r];
      const pB = [curr[0] + (v2x / l2) * r, curr[1] + (v2y / l2) * r];
      if (i === 0) ctx.moveTo(pA[0], pA[1]);
      else ctx.lineTo(pA[0], pA[1]);
      ctx.quadraticCurveTo(curr[0], curr[1], pB[0], pB[1]);
    }
    ctx.closePath();
  }

  function drawPieceDirect(ctx, cx, cy, cellW, cellH, piece, isOpponentOriented, letterMode, liftFactor) {
    const ratio = RATIOS[piece.type] || RATIOS.P;
    // Larger, high-clarity piece silhouette inspired by Hon-Kaya title match presentation
    const W = cellW * 0.855 * ratio.w;
    const H = cellH * 0.885 * ratio.h;
    const tBase = 0.086 * H * ratio.t;
    const tShoulder = 0.056 * H * ratio.t;
    const tApex = 0.044 * H * ratio.t;
    const ex = 0.012 * W;
    const lift = liftFactor || 0;

    // Pentagon vertices in local top-pointing coordinates
    const rawPts = [
      [0, -0.500 * H],
      [0.395 * W, -0.355 * H],
      [0.500 * W, 0.500 * H],
      [-0.500 * W, 0.500 * H],
      [-0.395 * W, -0.355 * H]
    ];
    // Rotate points 180 deg if opponent-facing (keeps screen-space lighting consistent!)
    const pts = isOpponentOriented
      ? rawPts.map(([x, y]) => [-x, -y])
      : rawPts;
    const radii = [0.032 * W, 0.032 * W, 0.024 * W, 0.024 * W, 0.032 * W];

    ctx.save();
    ctx.translate(cx, cy);

    // 1. Two-layer contact & cast drop shadow (unified top-left light -> bottom-right shadow)
    const shOffX = 2.6 + lift * 6.5;
    const shOffY = 4.4 + lift * 9.5;
    const shBlur = 6.5 + lift * 10.0;
    ctx.save();
    ctx.shadowColor = `rgba(34, 17, 4, ${0.42 - lift * 0.14})`;
    ctx.shadowBlur = shBlur;
    ctx.shadowOffsetX = shOffX;
    ctx.shadowOffsetY = shOffY;
    traceRoundedPentagon(ctx, pts, radii);
    ctx.fillStyle = '#9C7030';
    ctx.fill();
    ctx.restore();

    // 2. 2.5D Wedge Thickness Skirt (Sente: thick flat base; Gote: thin V-shaped bevel!)
    if (!isOpponentOriented) {
      // Bottom thick edge P3 -> P2
      const p3 = pts[3], p2 = pts[2], p1 = pts[1];
      const baseGrad = ctx.createLinearGradient(0, p2[1], 0, p2[1] + tBase);
      baseGrad.addColorStop(0, '#A47533');
      baseGrad.addColorStop(1, '#754C19');
      ctx.fillStyle = baseGrad;
      ctx.beginPath();
      ctx.moveTo(p3[0], p3[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p2[0] + ex, p2[1] + tBase);
      ctx.lineTo(p3[0] + ex, p3[1] + tBase);
      ctx.closePath();
      ctx.fill();

      // Right side subtle edge
      ctx.fillStyle = '#8B5E24';
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p2[0] + ex, p2[1] + tBase);
      ctx.lineTo(p1[0] + ex * 0.65, p1[1] + tShoulder);
      ctx.closePath();
      ctx.fill();
    } else {
      // Opponent facing down: P0 is at bottom tip, P1 is bottom-left shoulder, P4 is bottom-right shoulder
      const p0 = pts[0], p1 = pts[1], p4 = pts[4];
      // Left-bottom bevel (catches top-left light -> brighter)
      ctx.fillStyle = '#B88842';
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(p0[0] + ex * 0.5, p0[1] + tApex);
      ctx.lineTo(p1[0] + ex * 0.4, p1[1] + tShoulder);
      ctx.closePath();
      ctx.fill();

      // Right-bottom bevel (in shadow -> darker)
      ctx.fillStyle = '#845821';
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p4[0], p4[1]);
      ctx.lineTo(p4[0] + ex * 0.8, p4[1] + tShoulder);
      ctx.lineTo(p0[0] + ex * 0.5, p0[1] + tApex);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Top face: Crisp ivory-gold Mikurajima Tsuge wood for instant high contrast againstkaya board
    traceRoundedPentagon(ctx, pts, radii);
    const faceGrad = ctx.createLinearGradient(-0.5 * W, -0.5 * H, 0.5 * W, 0.5 * H);
    faceGrad.addColorStop(0.00, '#FAF0D1');
    faceGrad.addColorStop(0.52, '#EED398');
    faceGrad.addColorStop(1.00, '#DAB369');
    ctx.fillStyle = faceGrad;
    ctx.fill();

    // Clip to top face for subtle wood grain & torafu
    ctx.save();
    traceRoundedPentagon(ctx, pts, radii);
    ctx.clip();

    const seed = piece.seed || 7;
    // Vertical Tsuge fine straight grain
    ctx.strokeStyle = 'rgba(170, 120, 48, 0.11)';
    ctx.lineWidth = 0.85;
    for (let i = -7; i <= 7; i++) {
      const gx = (i / 7.5) * 0.48 * W + Math.sin(seed + i * 1.7) * 1.0;
      ctx.beginPath();
      ctx.moveTo(gx, -0.55 * H);
      ctx.quadraticCurveTo(gx + Math.cos(seed + i) * 1.1, 0, gx, 0.55 * H);
      ctx.stroke();
    }
    // Subtle Torafu shimmer bands
    ctx.fillStyle = 'rgba(182, 126, 48, 0.08)';
    for (let b = 0; b < 4; b++) {
      const by = (-0.36 + b * 0.24 + ((seed % 5) - 2) * 0.015) * H;
      ctx.save();
      ctx.translate(0, by);
      ctx.rotate(((seed % 2 === 0 ? 1 : -1) * 8) * Math.PI / 180);
      ctx.fillRect(-0.6 * W, 0, 1.2 * W, 0.055 * H);
      ctx.restore();
    }

    // Subtle vermilion inner glow for promoted pieces (instant visual & colorblind-safe cue)
    if (piece.promoted) {
      ctx.strokeStyle = 'rgba(175, 33, 24, 0.16)';
      ctx.lineWidth = 2.0;
      traceRoundedPentagon(ctx, pts.map(([x, y]) => [x * 0.92, y * 0.92]), radii);
      ctx.stroke();
    }
    ctx.restore();

    // Thread bevel highlight (top-left bright, bottom-right warm shade) + outer contour
    ctx.strokeStyle = 'rgba(255, 251, 236, 0.62)';
    ctx.lineWidth = 1.1;
    traceRoundedPentagon(ctx, pts.map(([x, y]) => [x * 0.96, y * 0.96]), radii);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(88, 54, 18, 0.48)';
    ctx.lineWidth = 0.85;
    traceRoundedPentagon(ctx, pts, radii);
    ctx.stroke();

    // 4. 3-Pass Moriage Raised Lacquer Lettering
    ctx.save();
    if (isOpponentOriented) ctx.rotate(Math.PI);

    const isPro = Boolean(piece.promoted);
    const inkColor = isPro ? '#BA1E16' : '#0E0A08';
    const inkShadow = isPro ? 'rgba(72, 14, 8, 0.24)' : 'rgba(56, 32, 10, 0.22)';
    const inkHi = isPro ? 'rgba(255, 224, 206, 0.20)' : 'rgba(255, 248, 232, 0.14)';
    const sgn = isOpponentOriented ? -1 : 1; // Keep screen-space light offset consistent!
    const fontFamily = '"Yu Mincho", "BIZ UDPMincho", "HGSeikaishotaiPRO", "MS PMincho", serif';

    const drawChar = (ch, yPos, fontPx, scaleX, scaleY) => {
      ctx.save();
      ctx.translate(0, yPos);
      ctx.scale(scaleX, scaleY);
      ctx.font = `900 ${fontPx}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Pass 1: Raised lacquer micro-shadow
      ctx.fillStyle = inkShadow;
      ctx.fillText(ch, 0.5 * sgn, 0.8 * sgn);

      // Pass 2: Crisp bold lacquer body
      ctx.fillStyle = inkColor;
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = Math.max(0.75, 0.015 * H);
      ctx.strokeText(ch, 0, 0);
      ctx.fillText(ch, 0, 0);

      // Pass 3: Subtle surface sheen
      ctx.strokeStyle = inkHi;
      ctx.lineWidth = Math.max(0.25, 0.004 * H);
      ctx.strokeText(ch, -0.3 * sgn, -0.4 * sgn);
      ctx.restore();
    };

    if (isPro) {
      const ch = PROMOTED_LABELS[piece.type] || piece.type;
      const sz = (piece.type === 'P' ? 0.52 : 0.54) * H;
      drawChar(ch, 0.05 * H, sz, 1.0, 1.05);
    } else if (letterMode === 1) {
      const key = piece.type === 'K' ? (piece.color === 'b' ? 'K_b' : 'K_w') : piece.type;
      const ch = LABELS_1[key] || piece.type;
      drawChar(ch, 0.05 * H, 0.53 * H, 1.0, 1.04);
    } else {
      const key = piece.type === 'K' ? (piece.color === 'b' ? 'K_b' : 'K_w') : piece.type;
      const pair = LABELS_2[key] || [piece.type, ''];
      drawChar(pair[0], -0.140 * H, 0.365 * H, 1.00, 1.03);
      if (pair[1]) drawChar(pair[1], 0.228 * H, 0.330 * H, 0.96, 1.01);
    }

    ctx.restore();
    ctx.restore();
  }

  function getSprite(piece, isOpponentOriented, cellW, cellH, letterMode) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cachedCellW !== cellW || cachedLetterMode !== letterMode || cachedDpr !== dpr) {
      cache.clear();
      cachedCellW = cellW;
      cachedLetterMode = letterMode;
      cachedDpr = dpr;
    }
    const key = `${piece.color}_${piece.type}_${piece.promoted ? 1 : 0}_${isOpponentOriented ? 1 : 0}`;
    let spr = cache.get(key);
    if (!spr) {
      const pad = 16;
      const w = Math.ceil(cellW + pad * 2);
      const h = Math.ceil(cellH + pad * 2);
      const c = document.createElement('canvas');
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPieceDirect(ctx, w / 2, h / 2, cellW, cellH, { ...piece, seed: (piece.type.charCodeAt(0) * 13 + (piece.promoted ? 7 : 0)) }, isOpponentOriented, letterMode, 0);
      spr = { canvas: c, w, h };
      cache.set(key, spr);
    }
    return spr;
  }

  function drawPieceOnBoard(ctx, cx, cy, piece, isOpponentOriented, cellW, cellH, letterMode, alpha) {
    const spr = getSprite(piece, isOpponentOriented, cellW, cellH, letterMode);
    if (alpha !== undefined && alpha < 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(spr.canvas, cx - spr.w / 2, cy - spr.h / 2, spr.w, spr.h);
      ctx.restore();
    } else {
      ctx.drawImage(spr.canvas, cx - spr.w / 2, cy - spr.h / 2, spr.w, spr.h);
    }
  }

  function drawHandPieceCanvas(canvas, color, type, letterMode, isOpponentOriented) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 48, h = 52;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawPieceDirect(ctx, w / 2, h / 2 - 1, 42, 46, { color, type, promoted: false, seed: type.charCodeAt(0) }, Boolean(isOpponentOriented), letterMode, 0);
  }

  /**
   * 4-Phase Wrist-Snap Animation Evaluator (Craftsman Spec):
   * 0.00-0.18 Lift -> 0.18-0.72 Arc flight (+ flip if promote) -> 0.72-0.86 Pause -> 0.86-1.00 Snap strike
   */
  function evalMoveAnim(p, sx, sy, ex, ey, cellH, isPromote) {
    let posT = 0, scale = 1, liftY = 0, tilt = 0, scaleX = 1, showPromoted = false;
    const dx = ex - sx, dy = ey - sy;
    const dist = Math.hypot(dx, dy);

    if (p < 0.18) {
      const t = p / 0.18;
      const e = 1 - Math.pow(1 - t, 3);
      posT = 0.08 * e;
      scale = 1.0 + 0.085 * e;
      liftY = -0.14 * cellH * e;
      tilt = (dx >= 0 ? 1 : -1) * 0.042 * e;
    } else if (p < 0.72) {
      const t = (p - 0.18) / 0.54;
      const e = 1 - Math.pow(1 - t, 2.4);
      posT = 0.08 + 0.88 * e;
      const arc = Math.sin(t * Math.PI);
      scale = 1.085 + 0.035 * arc;
      liftY = (-0.14 - 0.055 * arc) * cellH;
      tilt = (dx >= 0 ? 1 : -1) * 0.042 * (1 - t * 0.4);
    } else if (p < 0.86) {
      const t = (p - 0.72) / 0.14;
      posT = 0.96 + 0.04 * t;
      scale = 1.085 + 0.012 * t; // brief pause / gather before snap
      liftY = (-0.14 - 0.02 * t) * cellH;
      tilt = (dx >= 0 ? 1 : -1) * 0.02 * (1 - t);
    } else if (p < 0.95) {
      const t = (p - 0.86) / 0.09;
      const e = Math.pow(t, 5); // easeInQuint sharp snap!
      posT = 1.0;
      scale = 1.097 + (0.992 - 1.097) * e;
      liftY = -0.16 * cellH * (1 - e);
      tilt = 0;
    } else {
      const t = (p - 0.95) / 0.05;
      posT = 1.0;
      scale = 0.992 + 0.008 * t;
      liftY = 0;
      tilt = 0;
    }

    if (isPromote) {
      if (p >= 0.42 && p <= 0.72) {
        const ft = (p - 0.42) / 0.30;
        scaleX = Math.max(0.08, Math.abs(Math.cos(ft * Math.PI)));
        showPromoted = ft >= 0.5;
      } else if (p > 0.72) {
        showPromoted = true;
      }
    }

    const arcSide = Math.sin(posT * Math.PI) * Math.min(18, dist * 0.05);
    const x = sx + dx * posT;
    const y = sy + dy * posT - arcSide + liftY;
    return { x, y, scale, scaleX, tilt, lift: Math.max(0, -liftY / (0.20 * cellH)), showPromoted };
  }

  return { clearCache, drawPieceOnBoard, drawPieceDirect, drawHandPieceCanvas, evalMoveAnim };
})();
