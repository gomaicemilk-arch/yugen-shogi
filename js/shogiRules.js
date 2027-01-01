'use strict';

/**
 * Complete Client-Side Official Shogi Rules Engine (for UI legal move hints,
 * strict Nifu / Uchifuzume / dead-end / checkmate validation, SFEN/USI/KIF formatting,
 * and King Danger / Attack Heatmaps for the Yugen Shitsugei overlay).
 */
(typeof self !== 'undefined' ? self : window).ShogiRules = (function () {
  const START_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
  const HAND_ORDER = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
  const KANJI_FILE = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];
  const KANJI_RANK = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const PIECE_KANJI = {
    P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉',
    '+P': 'と', '+L': '成香', '+N': '成桂', '+S': '成銀', '+B': '馬', '+R': '龍'
  };

  function makeEmptyHand() {
    return { P: 0, L: 0, N: 0, S: 0, G: 0, B: 0, R: 0 };
  }

  function cloneState(st) {
    return {
      board: st.board.map((p) => (p ? { color: p.color, type: p.type, promoted: p.promoted, seed: p.seed } : null)),
      hand: { b: { ...st.hand.b }, w: { ...st.hand.w } },
      turn: st.turn,
      ply: st.ply,
      lastMove: st.lastMove ? { ...st.lastMove } : null
    };
  }

  function parseSfen(sfen) {
    const parts = (sfen || START_SFEN).trim().split(/\s+/);
    const ranks = parts[0].split('/');
    const board = new Array(81).fill(null);
    let seedCounter = 1;
    for (let r = 0; r < 9; r++) {
      let f = 8; // file index 0=1suji .. 8=9suji
      let pro = false;
      const row = ranks[r] || '';
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '+') { pro = true; continue; }
        if (ch >= '1' && ch <= '9') { f -= parseInt(ch, 10); pro = false; continue; }
        const color = ch === ch.toUpperCase() ? 'b' : 'w';
        const type = ch.toUpperCase();
        board[r * 9 + f] = { color, type, promoted: pro, seed: seedCounter++ };
        pro = false;
        f--;
      }
    }
    const turn = parts[1] === 'w' ? 'w' : 'b';
    const hand = { b: makeEmptyHand(), w: makeEmptyHand() };
    const hStr = parts[2] || '-';
    if (hStr !== '-') {
      let num = 0;
      for (let i = 0; i < hStr.length; i++) {
        const ch = hStr[i];
        if (ch >= '0' && ch <= '9') num = num * 10 + parseInt(ch, 10);
        else {
          const cnt = num || 1;
          num = 0;
          const color = ch === ch.toUpperCase() ? 'b' : 'w';
          const type = ch.toUpperCase();
          if (hand[color][type] !== undefined) hand[color][type] += cnt;
        }
      }
    }
    const ply = parseInt(parts[3] || '1', 10) || 1;
    return { board, hand, turn, ply, lastMove: null };
  }

  function toSfen(st) {
    const rows = [];
    for (let r = 0; r < 9; r++) {
      let s = '';
      let empty = 0;
      for (let f = 8; f >= 0; f--) {
        const p = st.board[r * 9 + f];
        if (!p) { empty++; continue; }
        if (empty > 0) { s += empty; empty = 0; }
        if (p.promoted) s += '+';
        s += p.color === 'b' ? p.type : p.type.toLowerCase();
      }
      if (empty > 0) s += empty;
      rows.push(s);
    }
    let hs = '';
    for (const c of ['b', 'w']) {
      for (const t of HAND_ORDER) {
        const cnt = st.hand[c][t] || 0;
        if (cnt > 0) {
          if (cnt > 1) hs += cnt;
          hs += c === 'b' ? t : t.toLowerCase();
        }
      }
    }
    return `${rows.join('/')} ${st.turn} ${hs || '-'} ${st.ply}`;
  }

  // Indexing: idx = r * 9 + f, where f = 0..8 (1-suji..9-suji), r = 0..8 (rank a..i, 1dan..9dan)
  function sqToUsi(f, r) {
    return String(f + 1) + String.fromCharCode(97 + r);
  }

  function usiToSq(str) {
    if (typeof str !== 'string' || str.length !== 2) return null;
    const f = parseInt(str[0], 10) - 1;
    const r = str.charCodeAt(1) - 97;
    if (!(f >= 0 && f <= 8 && r >= 0 && r <= 8)) return null;
    return { f, r, idx: r * 9 + f };
  }

  function pieceAttacksFrom(board, f, r, p) {
    const dir = p.color === 'b' ? -1 : 1; // b moves toward r=0
    const res = [];
    const addStep = (df, dr) => {
      const nf = f + df, nr = r + dr;
      if (nf >= 0 && nf < 9 && nr >= 0 && nr < 9) res.push(nr * 9 + nf);
    };
    const addRay = (df, dr) => {
      let nf = f + df, nr = r + dr;
      while (nf >= 0 && nf < 9 && nr >= 0 && nr < 9) {
        const idx = nr * 9 + nf;
        res.push(idx);
        if (board[idx]) break;
        nf += df; nr += dr;
      }
    };

    const goldMoves = () => {
      addStep(-1, dir); addStep(0, dir); addStep(1, dir);
      addStep(-1, 0); addStep(1, 0); addStep(0, -dir);
    };

    if (p.promoted) {
      if (p.type === 'B') {
        addRay(-1, -1); addRay(1, -1); addRay(-1, 1); addRay(1, 1);
        addStep(0, -1); addStep(0, 1); addStep(-1, 0); addStep(1, 0);
      } else if (p.type === 'R') {
        addRay(0, -1); addRay(0, 1); addRay(-1, 0); addRay(1, 0);
        addStep(-1, -1); addStep(1, -1); addStep(-1, 1); addStep(1, 1);
      } else {
        goldMoves();
      }
      return res;
    }

    switch (p.type) {
      case 'P': addStep(0, dir); break;
      case 'L': addRay(0, dir); break;
      case 'N': addStep(-1, 2 * dir); addStep(1, 2 * dir); break;
      case 'S':
        addStep(-1, dir); addStep(0, dir); addStep(1, dir);
        addStep(-1, -dir); addStep(1, -dir);
        break;
      case 'G': goldMoves(); break;
      case 'B': addRay(-1, -1); addRay(1, -1); addRay(-1, 1); addRay(1, 1); break;
      case 'R': addRay(0, -1); addRay(0, 1); addRay(-1, 0); addRay(1, 0); break;
      case 'K':
        for (let df = -1; df <= 1; df++)
          for (let dr = -1; dr <= 1; dr++)
            if (df || dr) addStep(df, dr);
        break;
    }
    return res;
  }

  function findKing(board, color) {
    for (let i = 0; i < 81; i++) {
      const p = board[i];
      if (p && p.color === color && p.type === 'K') return i;
    }
    return -1;
  }

  function isSquareAttacked(board, sqIdx, byColor) {
    for (let i = 0; i < 81; i++) {
      const p = board[i];
      if (!p || p.color !== byColor) continue;
      const f = i % 9, r = (i / 9) | 0;
      const atks = pieceAttacksFrom(board, f, r, p);
      if (atks.indexOf(sqIdx) !== -1) return true;
    }
    return false;
  }

  function isInCheck(st, color) {
    const kIdx = findKing(st.board, color);
    if (kIdx < 0) return false;
    return isSquareAttacked(st.board, kIdx, color === 'b' ? 'w' : 'b');
  }

  function canPromote(type, color, fromR, toR) {
    if (type === 'K' || type === 'G') return false;
    return color === 'b' ? (fromR <= 2 || toR <= 2) : (fromR >= 6 || toR >= 6);
  }

  function mustPromote(type, color, toR) {
    if (type === 'P' || type === 'L') return color === 'b' ? toR === 0 : toR === 8;
    if (type === 'N') return color === 'b' ? toR <= 1 : toR >= 7;
    return false;
  }

  function applyMoveUnchecked(st, mv) {
    const next = cloneState(st);
    const us = st.turn;
    const opp = us === 'b' ? 'w' : 'b';
    let captured = null;
    if (mv.drop) {
      next.hand[us][mv.drop]--;
      next.board[mv.to] = { color: us, type: mv.drop, promoted: false, seed: (st.ply * 37 + mv.to) % 97 + 1 };
    } else {
      const p = next.board[mv.from];
      captured = next.board[mv.to];
      if (captured && captured.type !== 'K') {
        next.hand[us][captured.type]++;
      }
      next.board[mv.from] = null;
      next.board[mv.to] = {
        color: p.color,
        type: p.type,
        promoted: p.promoted || Boolean(mv.promote),
        seed: p.seed
      };
    }
    next.turn = opp;
    next.ply = st.ply + 1;
    next.lastMove = {
      ...mv,
      color: us,
      captured: captured ? { ...captured } : null,
      usi: moveToUsi(mv)
    };
    return next;
  }

  function moveToUsi(mv) {
    const toF = mv.to % 9, toR = (mv.to / 9) | 0;
    if (mv.drop) return `${mv.drop}*${sqToUsi(toF, toR)}`;
    const frF = mv.from % 9, frR = (mv.from / 9) | 0;
    return `${sqToUsi(frF, frR)}${sqToUsi(toF, toR)}${mv.promote ? '+' : ''}`;
  }

  function parseUsiMove(st, usi) {
    if (!usi || usi.length < 4) return null;
    if (usi[1] === '*') {
      const drop = usi[0].toUpperCase();
      const to = usiToSq(usi.slice(2, 4));
      if (!to) return null;
      return { drop, to: to.idx, promote: false, usi };
    }
    const fr = usiToSq(usi.slice(0, 2));
    const to = usiToSq(usi.slice(2, 4));
    if (!fr || !to) return null;
    const promote = usi.endsWith('+');
    return { from: fr.idx, to: to.idx, promote, usi };
  }

  function generateLegalMoves(st, skipUchifuzumeCheck) {
    const us = st.turn;
    const opp = us === 'b' ? 'w' : 'b';
    const legal = [];

    // 1. Board moves
    for (let from = 0; from < 81; from++) {
      const p = st.board[from];
      if (!p || p.color !== us) continue;
      const frF = from % 9, frR = (from / 9) | 0;
      const targets = pieceAttacksFrom(st.board, frF, frR, p);
      for (const to of targets) {
        const dst = st.board[to];
        if (dst && dst.color === us) continue;
        const toR = (to / 9) | 0;
        const canPro = !p.promoted && canPromote(p.type, us, frR, toR);
        const mustPro = !p.promoted && mustPromote(p.type, us, toR);
        const variants = canPro ? (mustPro ? [true] : [true, false]) : [false];
        for (const promote of variants) {
          const mv = { from, to, promote, piece: p };
          const next = applyMoveUnchecked(st, mv);
          if (!isInCheck(next, us)) {
            mv.usi = moveToUsi(mv);
            legal.push(mv);
          }
        }
      }
    }

    // 2. Drops
    const pawnFiles = new Set();
    for (let i = 0; i < 81; i++) {
      const p = st.board[i];
      if (p && p.color === us && p.type === 'P' && !p.promoted) pawnFiles.add(i % 9);
    }

    for (const type of HAND_ORDER) {
      if ((st.hand[us][type] || 0) <= 0) continue;
      for (let to = 0; to < 81; to++) {
        if (st.board[to]) continue;
        const f = to % 9, r = (to / 9) | 0;
        if (type === 'P') {
          if (pawnFiles.has(f)) continue;
          if (us === 'b' ? r === 0 : r === 8) continue;
        } else if (type === 'L') {
          if (us === 'b' ? r === 0 : r === 8) continue;
        } else if (type === 'N') {
          if (us === 'b' ? r <= 1 : r >= 7) continue;
        }
        const mv = { drop: type, to, promote: false };
        const next = applyMoveUnchecked(st, mv);
        if (isInCheck(next, us)) continue;
        // Uchifuzume check
        if (!skipUchifuzumeCheck && type === 'P' && isInCheck(next, opp)) {
          const replies = generateLegalMoves(next, true);
          if (replies.length === 0) continue;
        }
        mv.usi = moveToUsi(mv);
        legal.push(mv);
      }
    }

    return legal;
  }

  function formatMoveJa(stBefore, mv) {
    if (!mv) return '';
    const mark = stBefore.turn === 'b' ? '☗' : '☖';
    const toF = mv.to % 9, toR = (mv.to / 9) | 0;
    const prevTo = stBefore.lastMove ? stBefore.lastMove.to : -1;
    const dest = (prevTo === mv.to) ? '同　' : (KANJI_FILE[toF] + KANJI_RANK[toR]);
    if (mv.drop) {
      return `${mark}${dest}${PIECE_KANJI[mv.drop]}打`;
    }
    const p = stBefore.board[mv.from];
    const key = p ? ((p.promoted ? '+' : '') + p.type) : 'P';
    const name = PIECE_KANJI[key] || key;
    const frF = mv.from % 9, frR = (mv.from / 9) | 0;
    const proStr = mv.promote ? '成' : '';
    return `${mark}${dest}${name}${proStr}(${frF + 1}${frR + 1})`;
  }

  /**
   * Compute attack counts per square for both sides and king danger scores (0..1)
   * for the Yugen Shitsugei L1 aura layer.
   */
  function computeAttackMap(st) {
    const atkB = new Int8Array(81);
    const atkW = new Int8Array(81);
    for (let i = 0; i < 81; i++) {
      const p = st.board[i];
      if (!p) continue;
      const f = i % 9, r = (i / 9) | 0;
      const list = pieceAttacksFrom(st.board, f, r, p);
      const arr = p.color === 'b' ? atkB : atkW;
      for (const sq of list) arr[sq]++;
    }

    const kingDanger = { b: 0, w: 0 };
    for (const c of ['b', 'w']) {
      const kIdx = findKing(st.board, c);
      if (kIdx < 0) continue;
      const kf = kIdx % 9, kr = (kIdx / 9) | 0;
      const oppAtk = c === 'b' ? atkW : atkB;
      let pressure = oppAtk[kIdx] * 3;
      for (let df = -1; df <= 1; df++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (!df && !dr) continue;
          const nf = kf + df, nr = kr + dr;
          if (nf >= 0 && nf < 9 && nr >= 0 && nr < 9) {
            pressure += oppAtk[nr * 9 + nf];
          }
        }
      }
      kingDanger[c] = Math.min(1, pressure / 9);
    }
    return { atkB, atkW, kingDanger };
  }

  function exportKif(movesHistory, startSfen) {
    const lines = [
      '# 幽玄将棋 — NeonShogi (Kohaku-Zero) KIF Export',
      `開始日時：${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
      startSfen && startSfen !== START_SFEN ? `手合割：その他` : '手合割：平手',
      '手数----指手---------消費時間--'
    ];
    for (let i = 0; i < movesHistory.length; i++) {
      const m = movesHistory[i];
      const num = String(i + 1).padStart(4, ' ');
      const ja = (m.ja || m.usi).replace(/^[☗☖]/, '');
      lines.push(`${num} ${ja}`);
    }
    return lines.join('\n');
  }

  return {
    START_SFEN,
    HAND_ORDER,
    KANJI_FILE,
    KANJI_RANK,
    PIECE_KANJI,
    parseSfen,
    toSfen,
    cloneState,
    sqToUsi,
    usiToSq,
    moveToUsi,
    parseUsiMove,
    applyMoveUnchecked,
    generateLegalMoves,
    isInCheck,
    findKing,
    formatMoveJa,
    computeAttackMap,
    exportKif
  };
})();
