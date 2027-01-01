'use strict';

/**
 * Layer 1 (Board Aura: last move, selection, legal move dots, king danger & attack heatmap)
 * & Layer 3 (SVG AI Thought Viz: Golden Thread MultiPV Bezier Arrows + PV Ghost Preview).
 */
window.AiOverlay = (function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function sqToCenter(idx, metrics, flipped) {
    const f = idx % 9; // 0=1suji .. 8=9suji
    const r = (idx / 9) | 0; // 0=1dan .. 8=9dan
    const col = flipped ? f : (8 - f);
    const row = flipped ? (8 - r) : r;
    return {
      x: metrics.padX + (col + 0.5) * metrics.cellW,
      y: metrics.padY + (row + 0.5) * metrics.cellH,
      col, row
    };
  }

  function renderAura(canvas, metrics, state, uiState) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(metrics.boardW * dpr);
    const th = Math.round(metrics.totalH * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
      canvas.style.width = metrics.boardW + 'px';
      canvas.style.height = metrics.totalH + 'px';
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, metrics.boardW, metrics.totalH);

    const { cellW, cellH, padX, padY } = metrics;
    const flipped = uiState.flipped;

    // 1. King Danger / Attack Control Aura
    if (uiState.auraMode !== 'off') {
      const map = ShogiRules.computeAttackMap(state);
      if (uiState.auraMode === 'king') {
        for (const c of ['b', 'w']) {
          const d = map.kingDanger[c];
          if (d < 0.25) continue;
          const kIdx = ShogiRules.findKing(state.board, c);
          if (kIdx < 0) continue;
          const pt = sqToCenter(kIdx, metrics, flipped);
          const rad = cellW * 1.45;
          const grad = ctx.createRadialGradient(pt.x, pt.y, cellW * 0.15, pt.x, pt.y, rad);
          grad.addColorStop(0, `rgba(175, 24, 18, ${(0.34 * d).toFixed(3)})`);
          grad.addColorStop(0.6, `rgba(130, 18, 14, ${(0.14 * d).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(130, 18, 14, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (uiState.auraMode === 'attacks') {
        for (let idx = 0; idx < 81; idx++) {
          const diff = map.atkB[idx] - map.atkW[idx];
          if (diff === 0) continue;
          const pt = sqToCenter(idx, metrics, flipped);
          const alpha = Math.min(0.28, Math.abs(diff) * 0.08);
          ctx.fillStyle = diff > 0 ? `rgba(244, 217, 140, ${alpha})` : `rgba(168, 36, 28, ${alpha})`;
          ctx.fillRect(pt.x - cellW / 2 + 1, pt.y - cellH / 2 + 1, cellW - 2, cellH - 2);
        }
      }
    }

    // 2. Last Move Highlight (2nd-image inspired luminous golden frame for instant recognition)
    if (state.lastMove) {
      const toPt = sqToCenter(state.lastMove.to, metrics, flipped);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 241, 186, 0.36)';
      ctx.fillRect(toPt.x - cellW / 2 + 1, toPt.y - cellH / 2 + 1, cellW - 2, cellH - 2);
      ctx.shadowColor = 'rgba(255, 232, 150, 0.72)';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#FFF0B8';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(toPt.x - cellW / 2 + 2, toPt.y - cellH / 2 + 2, cellW - 4, cellH - 4);
      ctx.restore();

      if (typeof state.lastMove.from === 'number') {
        const frPt = sqToCenter(state.lastMove.from, metrics, flipped);
        ctx.fillStyle = 'rgba(244, 217, 140, 0.16)';
        ctx.fillRect(frPt.x - cellW / 2 + 1, frPt.y - cellH / 2 + 1, cellW - 2, cellH - 2);
        ctx.strokeStyle = 'rgba(244, 217, 140, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(frPt.x - cellW / 2 + 2, frPt.y - cellH / 2 + 2, cellW - 4, cellH - 4);
      }
    }

    // 3. In-Check King Halo
    for (const c of ['b', 'w']) {
      if (ShogiRules.isInCheck(state, c)) {
        const kIdx = ShogiRules.findKing(state.board, c);
        if (kIdx >= 0) {
          const pt = sqToCenter(kIdx, metrics, flipped);
          ctx.strokeStyle = '#D63A2F';
          ctx.lineWidth = 2.6;
          ctx.strokeRect(pt.x - cellW / 2 + 2, pt.y - cellH / 2 + 2, cellW - 4, cellH - 4);
        }
      }
    }

    // 4. Selected Square Frame
    if (uiState.selectedSq !== null) {
      const pt = sqToCenter(uiState.selectedSq, metrics, flipped);
      ctx.fillStyle = 'rgba(244, 217, 140, 0.25)';
      ctx.fillRect(pt.x - cellW / 2 + 1, pt.y - cellH / 2 + 1, cellW - 2, cellH - 2);
      ctx.strokeStyle = '#F4D98C';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(pt.x - cellW / 2 + 2, pt.y - cellH / 2 + 2, cellW - 4, cellH - 4);
    }

    // 5. Legal Destination Markers (Gold dot for empty, Vermilion-Gold double ring for capture)
    if (uiState.legalTargets && uiState.legalTargets.length > 0) {
      const seen = new Set();
      for (const mv of uiState.legalTargets) {
        if (seen.has(mv.to)) continue;
        seen.add(mv.to);
        const pt = sqToCenter(mv.to, metrics, flipped);
        const hasTargetPiece = Boolean(state.board[mv.to]);
        if (hasTargetPiece) {
          ctx.strokeStyle = 'rgba(214, 58, 47, 0.85)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, cellW * 0.40, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(244, 217, 140, 0.75)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, cellW * 0.34, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(244, 217, 140, 0.76)';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, cellW * 0.13, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(42, 26, 10, 0.45)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
  }

  function renderAiArrows(svg, metrics, candidates, flipped, enabled, pvPreviewMoves) {
    svg.setAttribute('viewBox', `0 0 ${metrics.boardW} ${metrics.totalH}`);
    svg.style.width = metrics.boardW + 'px';
    svg.style.height = metrics.totalH + 'px';
    svg.innerHTML = '';
    if (!enabled) return;

    // SVG defs: golden gradient + soft glow + arrow marker
    const defs = document.createElementNS(SVG_NS, 'defs');
    defs.innerHTML = `
      <linearGradient id="goldThreadGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#C9A24B" />
        <stop offset="55%" stop-color="#F7E39C" />
        <stop offset="100%" stop-color="#FFF5D0" />
      </linearGradient>
      <filter id="goldGlow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.4" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    `;
    svg.appendChild(defs);

    const drawArrow = (usi, rankIdx, isPreview) => {
      if (!usi || usi.length < 4) return;
      const isDrop = usi[1] === '*';
      const toSq = ShogiRules.usiToSq(usi.slice(2, 4));
      if (!toSq) return;
      const end = sqToCenter(toSq.idx, metrics, flipped);

      const width = isPreview ? 3.2 : (rankIdx === 0 ? 3.8 : rankIdx === 1 ? 2.2 : 1.5);
      const opacity = isPreview ? 0.90 : (rankIdx === 0 ? 0.88 : rankIdx === 1 ? 0.45 : 0.28);
      const stroke = isPreview ? '#7FA8E8' : (rankIdx === 0 ? 'url(#goldThreadGrad)' : '#C9A24B');

      if (isDrop) {
        // Drop indicator: refined glowing ring + drop piece kanji badge
        const circle = document.createElementNS(SVG_NS, 'circle');
        circle.setAttribute('cx', end.x);
        circle.setAttribute('cy', end.y);
        circle.setAttribute('r', metrics.cellW * 0.36);
        circle.setAttribute('fill', 'none');
        circle.setAttribute('stroke', stroke);
        circle.setAttribute('stroke-width', width);
        circle.setAttribute('opacity', opacity);
        if (rankIdx === 0) circle.setAttribute('filter', 'url(#goldGlow)');
        svg.appendChild(circle);

        const label = document.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', end.x);
        label.setAttribute('y', end.y - metrics.cellH * 0.38);
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('fill', '#FFF2C8');
        label.setAttribute('font-size', '12');
        label.setAttribute('font-weight', '700');
        label.textContent = (isPreview ? `${rankIdx + 1}:` : '') + (ShogiRules.PIECE_KANJI[usi[0]] || usi[0]) + '打';
        svg.appendChild(label);
        return;
      }

      const frSq = ShogiRules.usiToSq(usi.slice(0, 2));
      if (!frSq) return;
      const start = sqToCenter(frSq.idx, metrics, flipped);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const dist = Math.hypot(dx, dy) || 1;

      // Trim end slightly so arrowhead sits gracefully in destination center
      const ux = dx / dist, uy = dy / dist;
      const ex = end.x - ux * 8;
      const ey = end.y - uy * 8;
      // Gentle artistic curve
      const curveOffset = Math.min(26, dist * 0.16) * (rankIdx % 2 === 0 ? 1 : -1);
      const mx = (start.x + ex) / 2 - uy * curveOffset;
      const my = (start.y + ey) / 2 + ux * curveOffset;

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', `M ${start.x} ${start.y} Q ${mx} ${my} ${ex} ${ey}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', stroke);
      path.setAttribute('stroke-width', width);
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('opacity', opacity);
      if (rankIdx === 0 || isPreview) path.setAttribute('filter', 'url(#goldGlow)');
      svg.appendChild(path);

      // Tapered brush arrowhead
      const ang = Math.atan2(end.y - my, end.x - mx);
      const headLen = 11 + width * 1.4;
      const p1x = end.x - headLen * Math.cos(ang - 0.36);
      const p1y = end.y - headLen * Math.sin(ang - 0.36);
      const p2x = end.x - headLen * Math.cos(ang + 0.36);
      const p2y = end.y - headLen * Math.sin(ang + 0.36);

      const head = document.createElementNS(SVG_NS, 'polygon');
      head.setAttribute('points', `${end.x},${end.y} ${p1x},${p1y} ${p2x},${p2y}`);
      head.setAttribute('fill', isPreview ? '#9EC2F8' : '#F7E39C');
      head.setAttribute('opacity', opacity);
      svg.appendChild(head);

      // Rank / step number pill for PV preview
      if (isPreview) {
        const badge = document.createElementNS(SVG_NS, 'circle');
        badge.setAttribute('cx', end.x);
        badge.setAttribute('cy', end.y);
        badge.setAttribute('r', '9');
        badge.setAttribute('fill', '#14100E');
        badge.setAttribute('stroke', '#F4D98C');
        badge.setAttribute('stroke-width', '1.4');
        svg.appendChild(badge);

        const num = document.createElementNS(SVG_NS, 'text');
        num.setAttribute('x', end.x);
        num.setAttribute('y', end.y + 4);
        num.setAttribute('text-anchor', 'middle');
        num.setAttribute('fill', '#F4D98C');
        num.setAttribute('font-size', '11');
        num.setAttribute('font-weight', '700');
        num.textContent = String(rankIdx + 1);
        svg.appendChild(num);
      }
    };

    if (pvPreviewMoves && pvPreviewMoves.length > 0) {
      const limit = Math.min(4, pvPreviewMoves.length);
      for (let i = 0; i < limit; i++) drawArrow(pvPreviewMoves[i], i, true);
    } else if (candidates && candidates.length > 0) {
      // Draw lower-ranked first so rank 1 sits proudly on top
      for (let i = Math.min(2, candidates.length - 1); i >= 0; i--) {
        const c = candidates[i];
        if (c && c.pv && c.pv.length > 0) drawArrow(c.pv[0], i, false);
      }
    }
  }

  return { sqToCenter, renderAura, renderAiArrows };
})();
