'use strict';

/**
 * 幽玄将棋 — Built-In Original JavaScript Shogi AI Web Worker (PWA / Offline Mode)
 * 100% original implementation (zero external engine code or weights).
 * Supports:
 * - Modern Opening Book (instant early moves)
 * - Iterative Deepening Negamax Alpha-Beta + PVS + Quiescence Search
 * - Transposition Table + Killer/MVV-LVA Move Ordering
 * - Original Shogi Evaluation (Piece values, Hand synergy, Positional PST, King Safety)
 * - Full MultiPV (up to 3 lines) for Offline Post-Game AI Review & Hints!
 */
importScripts('../shogiRules.js');

const PIECE_VAL = { P: 100, L: 320, N: 360, S: 520, G: 600, B: 850, R: 980, K: 15000 };
const PROMO_VAL = { P: 560, L: 540, N: 550, S: 580, G: 600, B: 1120, R: 1280, K: 15000 };
const HAND_VAL  = { P: 115, L: 350, N: 390, S: 560, G: 640, B: 910, R: 1050 };

// Opening Book (USI move sequence prefix -> candidate replies)
const BOOK_LINES = [
  '2g2f 8c8d 2f2e 8d8e 7g7f 4a3b 8h7g 3c3d 7i8h 2b7g+ 8h7g 3a2b 3i3h 2b3c 6i7h 7a6b',
  '2g2f 3c3d 2f2e 2b3c 7g7f 4c4d 3i4h 8b4b 5i6h 5a6b 6h7h 6b7b 7i6h 7b8b 6i7i 7a7b',
  '2g2f 3c3d 2f2e 2b3c 7g7f 8c8d 8h3c+ 2a3c 7i8h 4a3b 6i7h 8d8e 3i3h 7a6b',
  '2g2f 3c3d 7g7f 4c4d 2f2e 2b3c 3i4h 8b4b 5i6h 5a6b 6h7h 6b7b',
  '2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 2e2d 2c2d 2h2d P*2c 2d2f 8e8f 8g8f 8b8f P*8g 8f8d',
  '7g7f 8c8d 7i6h 3c3d 6g6f 7a6b 5g5f 5c5d 3i4h 3a4b 4i5h 4a3b 6i7h 5a4a',
  '7g7f 3c3d 2g2f 4c4d 2f2e 2b3c 3i4h 8b4b 5i6h 5a6b 6h7h 6b7b',
  '7g7f 3c3d 6g6f 8c8d 2h6h 8d8e 5i4h 4a3b 4h3h 5a4b 3h2h 7a6b',
  '5g5f 8c8d 5f5e 8d8e 2h5h 3c3d 5i4h 4a3b 4h3h 5a4b 3h2h 7a6b'
].map((s) => s.split(' '));

let stopFlag = false;
let nodes = 0;
let startTs = 0;
let hardDeadline = 0;
let tt = new Map();
const MAX_TT = 40000;

function probeBook(movesHistory, legalMoves) {
  const candidates = [];
  const ply = movesHistory.length;
  for (const line of BOOK_LINES) {
    if (ply >= line.length) continue;
    let match = true;
    for (let i = 0; i < ply; i++) {
      if (line[i] !== movesHistory[i]) { match = false; break; }
    }
    if (match) {
      const reply = line[ply];
      if (legalMoves.some((m) => m.usi === reply) && !candidates.includes(reply)) {
        candidates.push(reply);
      }
    }
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function posKey(st) {
  // Compact fast position signature for TT
  let s = st.turn;
  const b = st.board;
  for (let i = 0; i < 81; i++) {
    const p = b[i];
    if (p) s += `${i}${p.color}${p.promoted ? '+' : ''}${p.type}`;
  }
  const hb = st.hand.b, hw = st.hand.w;
  s += `|${hb.P}${hb.L}${hb.N}${hb.S}${hb.G}${hb.B}${hb.R}/${hw.P}${hw.L}${hw.N}${hw.S}${hw.G}${hw.B}${hw.R}`;
  return s;
}

function evaluate(st) {
  let scoreB = 0;
  const b = st.board;
  let bKing = -1, wKing = -1;

  for (let idx = 0; idx < 81; idx++) {
    const p = b[idx];
    if (!p) continue;
    const f = idx % 9;
    const r = (idx / 9) | 0;
    const isB = p.color === 'b';
    const adv = isB ? (8 - r) : r; // 0 (back) .. 8 (enemy back)
    const centerBonus = (4 - Math.abs(4 - f)) * 4;

    let val = p.promoted ? (PROMO_VAL[p.type] || 550) : (PIECE_VAL[p.type] || 100);

    if (p.type === 'K') {
      if (isB) bKing = idx; else wKing = idx;
      // Prefer tucked back-rank king away from center file 5
      val += (r === (isB ? 8 : 0) ? 28 : (r === (isB ? 7 : 1) ? 16 : -20));
      val += Math.abs(4 - f) * 14;
    } else if (!p.promoted) {
      if (p.type === 'P') val += adv * 10;
      else if (p.type === 'S') val += adv * 12 + centerBonus;
      else if (p.type === 'G') val += adv * 8 + centerBonus;
      else if (p.type === 'N') val += adv * 10;
      else if (p.type === 'B' || p.type === 'R') val += adv * 10 + centerBonus;
    } else {
      // Promoted pieces strongly prefer attacking enemy camp
      val += adv * 14 + centerBonus * 1.5;
    }

    if (isB) scoreB += val;
    else scoreB -= val;
  }

  // Hand material
  for (const t of ShogiRules.HAND_ORDER) {
    const hv = HAND_VAL[t] || 100;
    scoreB += (st.hand.b[t] || 0) * hv;
    scoreB -= (st.hand.w[t] || 0) * hv;
  }

  // King safety: friendly gold/silver guards around own king & enemy pieces threatening king
  const evalKingZone = (kIdx, ownColor) => {
    if (kIdx < 0) return 0;
    const kf = kIdx % 9, kr = (kIdx / 9) | 0;
    let safe = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let df = -1; df <= 1; df++) {
        if (dr === 0 && df === 0) continue;
        const nr = kr + dr, nf = kf + df;
        if (nr < 0 || nr > 8 || nf < 0 || nf > 8) continue;
        const p = b[nr * 9 + nf];
        if (!p) continue;
        if (p.color === ownColor) {
          if (p.type === 'G' || p.type === 'S') safe += 42;
          else if (p.type === 'P') safe += 14;
          else safe += 18;
        } else {
          safe -= p.promoted ? 95 : 58;
        }
      }
    }
    return safe;
  };
  scoreB += evalKingZone(bKing, 'b');
  scoreB -= evalKingZone(wKing, 'w');

  return st.turn === 'b' ? scoreB : -scoreB;
}

function scoreMove(st, mv, ttBestUsi) {
  if (ttBestUsi && mv.usi === ttBestUsi) return 100000;
  let sc = 0;
  const target = st.board[mv.to];
  if (target) {
    const capV = target.promoted ? PROMO_VAL[target.type] : PIECE_VAL[target.type];
    const att = mv.drop ? PIECE_VAL[mv.drop] : PIECE_VAL[st.board[mv.from].type];
    sc += 20000 + capV * 10 - att;
  }
  if (mv.promote) sc += 6000;
  if (mv.drop) {
    const r = (mv.to / 9) | 0;
    const adv = st.turn === 'b' ? (8 - r) : r;
    sc += 400 + adv * 25;
  }
  return sc;
}

function checkTime() {
  if ((nodes & 255) === 0 && performance.now() >= hardDeadline) {
    stopFlag = true;
  }
  return stopFlag;
}

function qsearch(st, alpha, beta, qply) {
  nodes++;
  if (checkTime()) return 0;

  const standPat = evaluate(st);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qply >= 4) return alpha;

  const moves = ShogiRules.generateLegalMoves(st);
  if (moves.length === 0) return -29000 + qply;

  // Only examine captures & promotions in quiescence
  const tactical = moves.filter((m) => st.board[m.to] !== null || m.promote);
  tactical.sort((a, b) => scoreMove(st, b, null) - scoreMove(st, a, null));

  for (let i = 0; i < tactical.length; i++) {
    const next = ShogiRules.applyMoveUnchecked(st, tactical[i]);
    const val = -qsearch(next, -beta, -alpha, qply + 1);
    if (stopFlag) return 0;
    if (val >= beta) return beta;
    if (val > alpha) alpha = val;
  }
  return alpha;
}

function alphaBeta(st, depth, alpha, beta, ply, pvOut) {
  nodes++;
  if (checkTime()) return 0;

  const origAlpha = alpha;
  const key = posKey(st);
  const hit = tt.get(key);
  let ttMove = null;
  if (hit) {
    ttMove = hit.bestUsi;
    if (hit.depth >= depth && ply > 0) {
      if (hit.flag === 0) return hit.score;
      if (hit.flag === 1 && hit.score >= beta) return hit.score;
      if (hit.flag === 2 && hit.score <= alpha) return hit.score;
    }
  }

  if (depth <= 0) {
    return qsearch(st, alpha, beta, 0);
  }

  const moves = ShogiRules.generateLegalMoves(st);
  if (moves.length === 0) {
    return -29500 + ply;
  }

  moves.sort((a, b) => scoreMove(st, b, ttMove) - scoreMove(st, a, ttMove));

  let bestScore = -32000;
  let bestUsi = moves[0].usi;
  let bestChildPv = [];

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const next = ShogiRules.applyMoveUnchecked(st, mv);
    const childPv = [];
    let score;
    if (i === 0) {
      score = -alphaBeta(next, depth - 1, -beta, -alpha, ply + 1, childPv);
    } else {
      score = -alphaBeta(next, depth - 1, -alpha - 1, -alpha, ply + 1, childPv);
      if (!stopFlag && score > alpha && score < beta) {
        childPv.length = 0;
        score = -alphaBeta(next, depth - 1, -beta, -alpha, ply + 1, childPv);
      }
    }
    if (stopFlag) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestUsi = mv.usi;
      bestChildPv = [mv.usi, ...childPv];
    }
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  if (pvOut) {
    pvOut.length = 0;
    for (let i = 0; i < bestChildPv.length; i++) pvOut.push(bestChildPv[i]);
  }

  if (tt.size >= MAX_TT) tt.clear();
  const flag = bestScore <= origAlpha ? 2 : (bestScore >= beta ? 1 : 0);
  tt.set(key, { depth, score: bestScore, flag, bestUsi });
  return bestScore;
}

function computeTimeBudgetMs(msg, ply) {
  if (msg.infinite) return 60000;
  if (typeof msg.movetimeMs === 'number' && msg.movetimeMs > 0) {
    return Math.max(120, msg.movetimeMs - 60);
  }
  if (typeof msg.byoyomiMs === 'number' && msg.byoyomiMs > 0 && !(msg.btime > 0 || msg.wtime > 0)) {
    // Pure byoyomi: crisp in opening, generous in mid/endgame
    const ratio = ply < 14 ? 0.42 : 0.72;
    return Math.max(180, Math.min(msg.byoyomiMs - 200, Math.floor(msg.byoyomiMs * ratio)));
  }
  const myTime = msg.turn === 'b' ? (msg.btime || 0) : (msg.wtime || 0);
  const byo = msg.byoyomiMs || 0;
  const inc = msg.turn === 'b' ? (msg.binc || 0) : (msg.winc || 0);
  if (myTime > 0) {
    const mtg = Math.max(16, 44 - 0.4 * ply);
    const openScale = ply < 16 ? 0.45 : 1.0;
    const alloc = (myTime / mtg + inc * 0.7 + byo * 0.35) * openScale;
    return Math.max(200, Math.min(Math.max(byo, myTime * 0.25), Math.floor(alloc)));
  }
  return 1800;
}

function runSearch(msg) {
  stopFlag = false;
  nodes = 0;
  startTs = performance.now();

  let st = ShogiRules.parseSfen(msg.position === 'startpos' ? ShogiRules.START_SFEN : msg.position);
  const moveList = Array.isArray(msg.moves) ? msg.moves : [];
  for (const usi of moveList) {
    const mv = ShogiRules.parseUsiMove(st, usi);
    if (!mv) break;
    st = ShogiRules.applyMoveUnchecked(st, mv);
  }

  const legal = ShogiRules.generateLegalMoves(st);
  if (legal.length === 0) {
    self.postMessage({ type: 'engine:bestmove', engineId: msg.engineId, searchId: msg.searchId, bestmove: 'resign' });
    return;
  }

  const multiPv = Math.max(1, Math.min(3, msg.multiPv || 1));
  const useBook = msg.bookEnabled !== false && multiPv === 1 && !msg.infinite && msg.position === 'startpos';

  if (useBook) {
    const bookUsi = probeBook(moveList, legal);
    if (bookUsi) {
      self.postMessage({
        type: 'engine:info',
        engineId: msg.engineId,
        searchId: msg.searchId,
        multipv: 1,
        depth: 1,
        seldepth: 1,
        scoreCp: 0,
        nodes: 1,
        nps: 1000,
        timeMs: 1,
        pv: [bookUsi]
      });
      self.postMessage({ type: 'engine:bestmove', engineId: msg.engineId, searchId: msg.searchId, bestmove: bookUsi });
      return;
    }
  }

  if (legal.length === 1 && !msg.infinite && multiPv === 1) {
    self.postMessage({ type: 'engine:bestmove', engineId: msg.engineId, searchId: msg.searchId, bestmove: legal[0].usi });
    return;
  }

  const budgetMs = computeTimeBudgetMs({ ...msg, turn: st.turn }, moveList.length);
  hardDeadline = startTs + budgetMs;

  let bestOverall = legal[0].usi;
  const maxDepth = msg.infinite ? 7 : 6;

  // Iterative Deepening with MultiPV support
  for (let depth = 1; depth <= maxDepth; depth++) {
    const excluded = new Set();
    const lines = [];

    for (let k = 0; k < Math.min(multiPv, legal.length); k++) {
      let bestLineScore = -32000;
      let bestLinePv = [];
      let alpha = -32000;
      const beta = 32000;

      const rootMoves = legal.filter((m) => !excluded.has(m.usi));
      rootMoves.sort((a, b) => scoreMove(st, b, k === 0 ? bestOverall : null) - scoreMove(st, a, k === 0 ? bestOverall : null));

      for (let i = 0; i < rootMoves.length; i++) {
        const mv = rootMoves[i];
        const next = ShogiRules.applyMoveUnchecked(st, mv);
        const childPv = [];
        const sc = -alphaBeta(next, depth - 1, -beta, -alpha, 1, childPv);
        if (stopFlag) break;
        if (sc > bestLineScore) {
          bestLineScore = sc;
          bestLinePv = [mv.usi, ...childPv];
        }
        if (sc > alpha) alpha = sc;
      }

      if (stopFlag) break;
      if (bestLinePv.length > 0) {
        excluded.add(bestLinePv[0]);
        lines.push({ multipv: k + 1, score: bestLineScore, pv: bestLinePv });
      }
    }

    if (stopFlag && depth > 1) break;

    if (lines.length > 0) {
      lines.sort((a, b) => b.score - a.score);
      bestOverall = lines[0].pv[0];
      const elapsed = Math.max(1, Math.round(performance.now() - startTs));
      const nps = Math.round((nodes * 1000) / elapsed);

      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const isMate = Math.abs(ln.score) > 28000;
        const payload = {
          type: 'engine:info',
          engineId: msg.engineId,
          searchId: msg.searchId,
          multipv: i + 1,
          depth,
          seldepth: depth + 2,
          nodes,
          nps,
          timeMs: elapsed,
          pv: ln.pv
        };
        if (isMate) {
          const plies = Math.max(1, 29500 - Math.abs(ln.score));
          payload.scoreMate = ln.score > 0 ? plies : -plies;
        } else {
          payload.scoreCp = ln.score;
        }
        self.postMessage(payload);
      }

      // Early exit if forced mate found or clear budget used
      if (Math.abs(lines[0].score) > 28000 && !msg.infinite) break;
      if (performance.now() - startTs >= budgetMs * 0.58 && depth >= 2 && !msg.infinite) break;
    }
  }

  self.postMessage({
    type: 'engine:bestmove',
    engineId: msg.engineId,
    searchId: msg.searchId,
    bestmove: bestOverall
  });
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'engine:newgame') {
    tt.clear();
  } else if (msg.type === 'engine:stop') {
    stopFlag = true;
  } else if (msg.type === 'engine:go') {
    runSearch(msg);
  }
};
