'use strict';

/**
 * Main Application Controller for 幽玄将棋 — 本榧 NeonShogi (Kohaku-Zero).
 * Features:
 * - Maximized Hon-Kaya desktop & touch-first smartphone responsive board sizing
 * - Flexible asymmetric time controls (3-min sudden death, 10s byoyomi, unlimited, human-free vs AI-10s, custom Sente/Gote)
 * - Accurate clock & timeout loss detection + 5-second countdown audio ticks
 * - Fast opening book & MultiPV=1 during games (no sluggish opening long thinks; full thinking in decisive mid/endgame!)
 * - Post-game Full AI Review (batch analysis, accuracy %, blunder/mistake/best badges, turning points, plain-Japanese advice,
 *   Top-3 AI recommended moves with hover arrows & one-click "try this move" branching!)
 * - Hybrid Engine support: .NET 10 Native Engine when connected to PC server, automatic Built-in Original JS AI Worker when offline/mobile PWA!
 */
(function () {
  // === Time Control Presets ===
  const TIME_PRESETS = {
    human_free_ai5: {
      label: '自分 無制限 / AI 5秒',
      build: (humanSide) => humanSide === 'w'
        ? { b: { type: 'byoyomi', mainMs: 0, byoyomiMs: 5000, incMs: 0 }, w: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 } }
        : { b: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 }, w: { type: 'byoyomi', mainMs: 0, byoyomiMs: 5000, incMs: 0 } }
    },
    human_free_ai10: {
      label: '自分 無制限 / AI 10秒',
      build: (humanSide) => humanSide === 'w'
        ? { b: { type: 'byoyomi', mainMs: 0, byoyomiMs: 10000, incMs: 0 }, w: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 } }
        : { b: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 }, w: { type: 'byoyomi', mainMs: 0, byoyomiMs: 10000, incMs: 0 } }
    },
    kiremake3: {
      label: '3分切れ負け',
      build: () => ({
        b: { type: 'kiremake', mainMs: 180000, byoyomiMs: 0, incMs: 0 },
        w: { type: 'kiremake', mainMs: 180000, byoyomiMs: 0, incMs: 0 }
      })
    },
    byo10: {
      label: '1手10秒',
      build: () => ({
        b: { type: 'byoyomi', mainMs: 0, byoyomiMs: 10000, incMs: 0 },
        w: { type: 'byoyomi', mainMs: 0, byoyomiMs: 10000, incMs: 0 }
      })
    },
    main3_byo10: {
      label: '3分 + 秒読み10秒',
      build: () => ({
        b: { type: 'main_byo', mainMs: 180000, byoyomiMs: 10000, incMs: 0 },
        w: { type: 'main_byo', mainMs: 180000, byoyomiMs: 10000, incMs: 0 }
      })
    },
    main10_byo30: {
      label: '10分 + 秒読み30秒',
      build: () => ({
        b: { type: 'main_byo', mainMs: 600000, byoyomiMs: 30000, incMs: 0 },
        w: { type: 'main_byo', mainMs: 600000, byoyomiMs: 30000, incMs: 0 }
      })
    },
    fischer5_5: {
      label: 'フィッシャー 5分+5秒',
      build: () => ({
        b: { type: 'fischer', mainMs: 300000, byoyomiMs: 0, incMs: 5000 },
        w: { type: 'fischer', mainMs: 300000, byoyomiMs: 0, incMs: 5000 }
      })
    },
    unlimited_both: {
      label: '双方 無制限',
      build: () => ({
        b: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 },
        w: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 }
      })
    }
  };

  // === Core Application State ===
  const app = {
    mode: 'human_ai',       // 'human_ai' | 'ai_ai' | 'analysis'
    humanSide: 'b',         // 'b' | 'w'
    senteEngine: 'neon-shogi',
    goteEngine: 'neon-shogi-2',
    engines: [],
    backendMode: 'connecting', // 'native' | 'local_pwa' | 'connecting'
    flipped: false,
    letterMode: 2,          // 2 = 二字駒, 1 = 一字駒
    vizEnabled: true,
    auraMode: 'king',       // 'king' | 'attacks' | 'off'
    activeSideTab: 'kifu',  // 'kifu' | 'review' | 'usi'

    // Position & Kifu timeline
    startSfen: ShogiRules.START_SFEN,
    states: [],             // Position states (index 0 = start)
    moves: [],              // { usi, ja, evalSente, timeSec } (length = states.length - 1)
    evals: [0],             // Sente-perspective cp per ply
    viewPly: 0,
    isBranch: false,
    mainBackup: null,

    // Game lifecycle
    gameOver: false,
    gameResultText: '',
    aiThinking: false,
    hinting: false,
    analyzing: false,
    activeThinkEngine: null,
    activeSearchId: 0,
    nextSearchId: 1,
    aiLoopRunning: false,
    aiDelayMs: 500,
    aiThinkMs: 1500,
    replayTimer: null,
    animRafId: null,
    resizeTimer: null,

    // Asymmetric Time Control State
    timeConfig: {
      b: { type: 'unlimited', mainMs: 0, byoyomiMs: 3000, incMs: 0 },
      w: { type: 'byoyomi', mainMs: 0, byoyomiMs: 5000, incMs: 0 }
    },
    timeLeft: { b: 0, w: 0 },
    turnStartTs: Date.now(),
    lastTickSec: { b: -1, w: -1 },

    // Post-Game AI Review State
    review: {
      running: false,
      cancelled: false,
      totalPlies: 0,
      currentPly: 0,
      perPly: {},       // ply -> { beforeCandidates, bestUsi, bestJa, bestEvalSente, afterEvalSente, deltaMover, grade, gradeLabel, playedUsi, playedJa }
      positions: {},    // ply -> candidates[] at state[ply]
      pendingResolve: null,
      pendingCandidates: []
    },

    // Interaction
    selectedSq: null,
    selectedHand: null,
    legalMovesCache: [],
    legalTargets: [],
    pendingPromo: null,
    drag: null,

    // Rendering & Animation
    metrics: null,
    activeAnim: null,
    candidates: [],
    pvPreviewMoves: null,
    lastArrowUpdateTs: 0,
    toastTimer: null,
    resignArmed: false
  };

  // === DOM References ===
  const el = {
    workspace: document.getElementById('workspace'),
    centerStage: document.getElementById('center-stage'),
    boardLayers: document.getElementById('board-layers'),
    canvasBoard: document.getElementById('layer-board'),
    canvasAura: document.getElementById('layer-aura'),
    canvasPieces: document.getElementById('layer-pieces'),
    svgAiViz: document.getElementById('layer-ai-viz'),
    canvasFx: document.getElementById('layer-fx'),
    layerHit: document.getElementById('layer-hit'),
    promoPopover: document.getElementById('promo-popover'),

    handTop: document.getElementById('hand-top'),
    handBottom: document.getElementById('hand-bottom'),
    komadaiTopLabel: document.getElementById('komadai-top-label'),
    komadaiBottomLabel: document.getElementById('komadai-bottom-label'),

    cardTop: document.getElementById('card-top'),
    cardBottom: document.getElementById('card-bottom'),
    markTop: document.getElementById('mark-top'),
    markBottom: document.getElementById('mark-bottom'),
    nameTop: document.getElementById('name-top'),
    nameBottom: document.getElementById('name-bottom'),
    roleTop: document.getElementById('role-top'),
    roleBottom: document.getElementById('role-bottom'),
    clockTop: document.getElementById('clock-top'),
    clockBottom: document.getElementById('clock-bottom'),
    byoyomiTop: document.getElementById('byoyomi-top'),
    byoyomiBottom: document.getElementById('byoyomi-bottom'),

    moveBanner: document.getElementById('move-banner'),
    timeRuleSummary: document.getElementById('time-rule-summary'),
    connBadge: document.getElementById('conn-badge'),
    gameStatePill: document.getElementById('game-state-pill'),
    engineLiveStrip: document.getElementById('engine-live-strip'),
    gameoverBanner: document.getElementById('gameover-banner'),
    gameoverText: document.getElementById('gameover-text'),

    evalFillSente: document.getElementById('eval-fill-sente'),
    evalGoldLine: document.getElementById('eval-gold-line'),
    evalTopNum: document.getElementById('eval-top-num'),
    evalBotNum: document.getElementById('eval-bot-num'),

    kifuCountLabel: document.getElementById('kifu-count-label'),
    kifuList: document.getElementById('kifu-list'),
    usiConsole: document.getElementById('usi-console'),

    // Review / Analysis pane elements
    reviewProgress: document.getElementById('review-progress'),
    reviewProgressFill: document.getElementById('review-progress-fill'),
    reviewProgressText: document.getElementById('review-progress-text'),
    reviewSummary: document.getElementById('review-summary'),
    sumAccB: document.getElementById('sum-acc-b'),
    sumAccW: document.getElementById('sum-acc-w'),
    sumBlunders: document.getElementById('sum-blunders'),
    turningPoints: document.getElementById('turning-points'),
    turningPointsWrap: document.getElementById('turning-points-wrap'),
    adviceTitle: document.getElementById('advice-title'),
    adviceBody: document.getElementById('advice-body'),
    adviceGradeBadge: document.getElementById('advice-grade-badge'),
    branchBar: document.getElementById('branch-bar'),

    teleEval: document.getElementById('tele-eval'),
    teleDepth: document.getElementById('tele-depth'),
    teleNps: document.getElementById('tele-nps'),
    teleNodes: document.getElementById('tele-nodes'),
    teleWinrate: document.getElementById('tele-winrate'),
    pvList: document.getElementById('pv-list'),
    evalGraphCanvas: document.getElementById('eval-graph-canvas'),
    graphPlyInfo: document.getElementById('graph-ply-info'),
    toast: document.getElementById('toast')
  };

  function currentState() {
    return app.states[app.viewPly];
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    if (app.toastTimer) clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2400);
  }

  // === Time Rule Formatting & Clock Logic ===
  function describeSideRule(cfg, isAi) {
    if (!cfg || cfg.type === 'unlimited') {
      return isAi ? `AI ${Math.round((cfg && cfg.byoyomiMs ? cfg.byoyomiMs : 3000) / 1000)}秒/手` : '無制限';
    }
    if (cfg.type === 'byoyomi') return `1手${Math.round(cfg.byoyomiMs / 1000)}秒`;
    if (cfg.type === 'kiremake') return `${Math.round(cfg.mainMs / 60000)}分切負`;
    if (cfg.type === 'main_byo') return `${Math.round(cfg.mainMs / 60000)}分+${Math.round(cfg.byoyomiMs / 1000)}秒`;
    if (cfg.type === 'fischer') return `${Math.round(cfg.mainMs / 60000)}分+${Math.round(cfg.incMs / 1000)}秒/手`;
    return '標準';
  }

  function updateTimeRuleSummary() {
    const bIsAi = app.mode === 'ai_ai' || (app.mode === 'human_ai' && app.humanSide === 'w');
    const wIsAi = app.mode === 'ai_ai' || (app.mode === 'human_ai' && app.humanSide === 'b');
    const bTxt = describeSideRule(app.timeConfig.b, bIsAi);
    const wTxt = describeSideRule(app.timeConfig.w, wIsAi);
    if (app.mode === 'analysis') {
      el.timeRuleSummary.textContent = '自由検討モード';
    } else if (bTxt === wTxt) {
      el.timeRuleSummary.textContent = bTxt;
    } else if (app.mode === 'human_ai') {
      const myTxt = app.humanSide === 'b' ? bTxt : wTxt;
      const aiTxt = app.humanSide === 'b' ? wTxt : bTxt;
      el.timeRuleSummary.textContent = `あなた ${myTxt} / AI ${aiTxt}`;
    } else {
      el.timeRuleSummary.textContent = `先手 ${bTxt} / 後手 ${wTxt}`;
    }
  }

  function formatMs(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function getClockSnapshot(color, nowTs) {
    const cfg = app.timeConfig[color];
    const st = currentState();
    const isActive = !app.gameOver && app.mode !== 'analysis' && app.viewPly === app.states.length - 1 && st && st.turn === color && !app.review.running;
    const elapsed = isActive ? Math.max(0, nowTs - app.turnStartTs) : 0;

    if (!cfg || cfg.type === 'unlimited') {
      const isAi = app.mode === 'ai_ai' || (app.mode === 'human_ai' && color !== app.humanSide);
      return {
        mainText: '無制限',
        subText: isAi ? `AI約${Math.round(((cfg && cfg.byoyomiMs) || 3000) / 1000)}秒/手` : '時間切れなし',
        urgent: false,
        timedOut: false,
        warnSec: -1
      };
    }

    if (cfg.type === 'byoyomi') {
      const rem = Math.max(0, cfg.byoyomiMs - elapsed);
      const sec = Math.ceil(rem / 1000);
      return {
        mainText: formatMs(rem),
        subText: `1手${Math.round(cfg.byoyomiMs / 1000)}秒`,
        urgent: isActive && rem <= 5000,
        timedOut: isActive && rem <= 0,
        warnSec: isActive && sec <= 5 && sec >= 1 ? sec : -1
      };
    }

    if (cfg.type === 'kiremake' || cfg.type === 'fischer') {
      const rem = Math.max(0, app.timeLeft[color] - elapsed);
      const sec = Math.ceil(rem / 1000);
      return {
        mainText: formatMs(rem),
        subText: cfg.type === 'fischer' ? `+${Math.round(cfg.incMs / 1000)}秒/手` : '切れ負け',
        urgent: isActive && rem <= 15000,
        timedOut: isActive && rem <= 0,
        warnSec: isActive && sec <= 5 && sec >= 1 ? sec : -1
      };
    }

    // main_byo
    const baseMain = app.timeLeft[color];
    if (baseMain > elapsed) {
      const remMain = baseMain - elapsed;
      return {
        mainText: formatMs(remMain),
        subText: `秒読 ${Math.round(cfg.byoyomiMs / 1000)}秒`,
        urgent: isActive && remMain <= 10000,
        timedOut: false,
        warnSec: -1
      };
    } else {
      const over = elapsed - baseMain;
      const remByo = Math.max(0, cfg.byoyomiMs - over);
      const sec = Math.ceil(remByo / 1000);
      return {
        mainText: formatMs(remByo),
        subText: isActive ? '秒読み中!' : `秒読 ${Math.round(cfg.byoyomiMs / 1000)}秒`,
        urgent: isActive && remByo <= 5000,
        timedOut: isActive && remByo <= 0,
        warnSec: isActive && sec <= 5 && sec >= 1 ? sec : -1
      };
    }
  }

  function handleTimeoutLoss(loserColor) {
    if (app.gameOver) return;
    stopAllEngines();
    app.gameOver = true;
    app.aiLoopRunning = false;
    const winnerColor = loserColor === 'b' ? 'w' : 'b';
    const winner = winnerColor === 'b' ? '先手 (☗)' : '後手 (☖)';
    const loser = loserColor === 'b' ? '先手' : '後手';
    app.gameResultText = `${loser}時間切れ — ${winner}の勝ち`;
    el.gameStatePill.textContent = app.gameResultText;
    VfxCutin.showCutin('時間切', '終局', true, 1300);
    if (app.mode === 'human_ai') {
      if (winnerColor === app.humanSide) { ShogiAudio.playVictory(); ShogiVoice.speakEvent('win'); }
      else { ShogiAudio.playDefeat(); ShogiVoice.speakEvent('timeout'); }
    } else {
      ShogiAudio.playEndgameBell();
      ShogiVoice.speakEvent('timeout');
    }
    showGameOverBanner(app.gameResultText);
    showToast(app.gameResultText);
    renderPlayerCards();
  }

  function updateClockDisplay() {
    if (app.states.length === 0) return;
    const now = Date.now();
    const topColor = app.flipped ? 'b' : 'w';
    const botColor = app.flipped ? 'w' : 'b';
    const sTop = getClockSnapshot(topColor, now);
    const sBot = getClockSnapshot(botColor, now);

    el.clockTop.textContent = sTop.mainText;
    el.byoyomiTop.textContent = sTop.subText;
    el.cardTop.classList.toggle('urgent', sTop.urgent);

    el.clockBottom.textContent = sBot.mainText;
    el.byoyomiBottom.textContent = sBot.subText;
    el.cardBottom.classList.toggle('urgent', sBot.urgent);

    // Crisp wooden tick + voice countdown in final 5 seconds for human player
    for (const [col, snap] of [[topColor, sTop], [botColor, sBot]]) {
      const isHumanTurn = app.mode === 'human_ai' && col === app.humanSide;
      if (snap.warnSec > 0 && app.lastTickSec[col] !== snap.warnSec) {
        app.lastTickSec[col] = snap.warnSec;
        if (isHumanTurn) {
          ShogiAudio.playTick(snap.warnSec <= 3);
          ShogiVoice.speakCountdown(snap.warnSec);
        }
      } else if (snap.warnSec < 0) {
        app.lastTickSec[col] = -1;
      }
      // Enforce timeout loss cleanly (for human immediately, for AI with small 350ms grace so bestmove arrives)
      if (snap.timedOut && !app.gameOver) {
        if (isHumanTurn) {
          handleTimeoutLoss(col);
          return;
        } else {
          // Give AI brief network/IPC grace (500ms) before calling timeout
          const cfg = app.timeConfig[col];
          const elapsed = now - app.turnStartTs;
          const maxAllowed = (cfg.type === 'byoyomi' ? cfg.byoyomiMs : (app.timeLeft[col] + (cfg.type === 'main_byo' ? cfg.byoyomiMs : 0))) + 800;
          if (elapsed > maxAllowed) {
            handleTimeoutLoss(col);
            return;
          }
        }
      }
    }
  }

  // === Layout & Responsive Board Sizing ===
  function isMobileViewport() {
    const vw = Math.min(window.innerWidth || 390, document.documentElement.clientWidth || window.innerWidth || 390);
    return vw <= 860;
  }

  function openMobilePanel(tabName) {
    if (tabName) switchSideTab(tabName);
    if (isMobileViewport() && el.workspace) {
      el.workspace.classList.add('mobile-panel-open');
      setTimeout(() => {
        resizeAll();
        if (app.activeSideTab === 'review') {
          EvalGraph.draw(el.evalGraphCanvas, app.evals, app.viewPly, app.review.perPly);
        }
      }, 40);
    }
  }

  function closeMobilePanel() {
    if (el.workspace && el.workspace.classList.contains('mobile-panel-open')) {
      el.workspace.classList.remove('mobile-panel-open');
      setTimeout(() => resizeAll(), 40);
    }
  }

  function resizeAll() {
    if (!el.centerStage) return;
    const vw = Math.min(window.innerWidth || 390, document.documentElement.clientWidth || window.innerWidth || 390);
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const isMobile = vw <= 860;
    const rect = el.centerStage.getBoundingClientRect();

    let availW, availH;
    if (isMobile) {
      const panelOpen = el.workspace && el.workspace.classList.contains('mobile-panel-open');
      availW = Math.max(230, vw - 14);
      if (panelOpen) {
        // Split mode when viewing Kifu / Post-game Review: keep compact board visible above panel
        availH = Math.max(230, Math.min(vh * 0.43, availW * 1.14));
      } else {
        // Locked 1-screen play mode: fit header + top/bottom cards + board + status + mobile dock cleanly!
        const reservedH = app.gameOver ? 308 : 262;
        availH = Math.max(240, Math.min(vh - reservedH, availW * 1.14));
      }
    } else {
      const wingW = vw <= 1120 ? 132 : 162;
      const gapTotal = vw <= 1120 ? 16 : 28;
      availW = Math.max(340, rect.width - wingW * 2 - gapTotal);
      availH = Math.max(360, rect.height - (app.gameOver ? 82 : 34));
    }

    app.metrics = BoardRenderer.computeMetrics(availW, availH);
    el.boardLayers.style.width = app.metrics.boardW + 'px';
    el.boardLayers.style.height = app.metrics.totalH + 'px';

    BoardRenderer.renderBoard(el.canvasBoard, app.metrics, app.flipped);
    VfxCutin.bindCanvas(el.canvasFx, app.metrics);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.canvasPieces.width = Math.round(app.metrics.boardW * dpr);
    el.canvasPieces.height = Math.round(app.metrics.totalH * dpr);
    el.canvasPieces.style.width = app.metrics.boardW + 'px';
    el.canvasPieces.style.height = app.metrics.totalH + 'px';

    renderAll();
  }

  function switchSideTab(tabName) {
    app.activeSideTab = tabName;
    document.querySelectorAll('.side-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.panel === tabName);
    });
    document.getElementById('pane-kifu').classList.toggle('hidden', tabName !== 'kifu');
    document.getElementById('pane-review').classList.toggle('hidden', tabName !== 'review');
    document.getElementById('pane-usi').classList.toggle('hidden', tabName !== 'usi');

    const expand = (tabName === 'review');
    el.workspace.classList.toggle('review-open', expand);
    setTimeout(() => {
      resizeAll();
      if (expand) EvalGraph.draw(el.evalGraphCanvas, app.evals, app.viewPly, app.review.perPly);
    }, 240);
  }

  function showGameOverBanner(text) {
    el.gameoverText.textContent = text;
    el.gameoverBanner.classList.remove('hidden');
    resizeAll();
  }

  function hideGameOverBanner() {
    el.gameoverBanner.classList.add('hidden');
  }

  function renderAll() {
    if (!app.metrics || app.states.length === 0) return;
    const st = currentState();
    AiOverlay.renderAura(el.canvasAura, app.metrics, st, {
      flipped: app.flipped,
      auraMode: app.auraMode,
      selectedSq: app.selectedSq,
      legalTargets: app.legalTargets
    });
    renderPiecesLayer();

    // Only show AI arrows if visualization is ON and (reviewing/analyzing/hinting or has preview)
    const activeCandidates = getDisplayCandidatesForCurrentPly();
    AiOverlay.renderAiArrows(el.svgAiViz, app.metrics, activeCandidates, app.flipped, app.vizEnabled, app.pvPreviewMoves);

    renderHands();
    renderPlayerCards();
    renderKifuList();
    renderAdviceForCurrentPly();
    renderPvList();
    EvalGraph.draw(el.evalGraphCanvas, app.evals, app.viewPly, app.review.perPly);
    el.graphPlyInfo.textContent = `${app.viewPly} / ${app.states.length - 1}手目`;
    el.kifuCountLabel.textContent = `${app.viewPly} / ${app.states.length - 1}手目`;
    el.branchBar.classList.toggle('hidden', !app.isBranch);

    if (app.viewPly === 0) {
      el.moveBanner.textContent = '開始局面';
    } else {
      const m = app.moves[app.viewPly - 1];
      el.moveBanner.textContent = `第${app.viewPly}手 ${m ? m.ja : ''}`;
    }
  }

  function getDisplayCandidatesForCurrentPly() {
    if (app.candidates && app.candidates.length > 0) return app.candidates;
    if (app.review.positions[app.viewPly]) return app.review.positions[app.viewPly];
    return [];
  }

  function cancelActiveAnim() {
    if (app.animRafId) {
      cancelAnimationFrame(app.animRafId);
      app.animRafId = null;
    }
    app.activeAnim = null;
  }

  function renderPiecesLayer() {
    if (app.animRafId) {
      cancelAnimationFrame(app.animRafId);
      app.animRafId = null;
    }
    const m = app.metrics;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ctx = el.canvasPieces.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, m.boardW, m.totalH);

    const st = currentState();
    if (!st) return;
    const anim = app.activeAnim;
    const skipTo = anim ? anim.toIdx : -1;

    for (let idx = 0; idx < 81; idx++) {
      if (idx === skipTo) continue;
      if (app.drag && app.drag.fromSq === idx && app.drag.active) continue;
      const p = st.board[idx];
      if (!p) continue;
      const pt = AiOverlay.sqToCenter(idx, m, app.flipped);
      const isOpp = app.flipped ? (p.color === 'b') : (p.color === 'w');
      PieceAtlas.drawPieceOnBoard(ctx, pt.x, pt.y, p, isOpp, m.cellW, m.cellH, app.letterMode, 1);
    }

    if (anim) {
      const p = Math.min(1, (performance.now() - anim.startTs) / anim.dur);
      const pose = PieceAtlas.evalMoveAnim(p, anim.sx, anim.sy, anim.ex, anim.ey, m.cellH, anim.isPromote);

      if (!anim.impactFired && p >= 0.95) {
        anim.impactFired = true;
        ShogiAudio.playMove(anim.audioOpts);
        if (anim.speechState && anim.speechMove && !anim.isGameOver) {
          ShogiVoice.speakMove(anim.speechState, anim.speechMove, anim.audioOpts.isCheck);
        }
        VfxCutin.spawnLandingImpact(anim.ex, anim.ey, anim.audioOpts.isCheck || anim.audioOpts.isCapture);
      }

      if (anim.isAi && p > 0.22 && p < 0.88 && VfxCutin.getMode() === 'full') {
        const trailAlphas = [0.20, 0.11, 0.05];
        for (let t = 0; t < 3; t++) {
          const tp = Math.max(0, p - (t + 1) * 0.07);
          const tPose = PieceAtlas.evalMoveAnim(tp, anim.sx, anim.sy, anim.ex, anim.ey, m.cellH, anim.isPromote);
          PieceAtlas.drawPieceOnBoard(ctx, tPose.x, tPose.y, anim.piece, anim.isOpp, m.cellW, m.cellH, app.letterMode, trailAlphas[t]);
        }
      }

      ctx.save();
      ctx.translate(pose.x, pose.y);
      ctx.rotate(pose.tilt);
      ctx.scale(pose.scale * pose.scaleX, pose.scale);
      const renderPiece = { ...anim.piece, promoted: anim.piece.promoted || pose.showPromoted };
      PieceAtlas.drawPieceDirect(ctx, 0, 0, m.cellW, m.cellH, renderPiece, anim.isOpp, app.letterMode, pose.lift);
      ctx.restore();

      if (p < 1) {
        app.animRafId = requestAnimationFrame(renderPiecesLayer);
      } else {
        app.activeAnim = null;
        renderPiecesLayer();
      }
    }

    if (app.drag && app.drag.active) {
      const isOpp = app.flipped ? (app.drag.piece.color === 'b') : (app.drag.piece.color === 'w');
      ctx.save();
      ctx.translate(app.drag.x, app.drag.y);
      ctx.scale(1.12, 1.12);
      PieceAtlas.drawPieceDirect(ctx, 0, 0, m.cellW, m.cellH, app.drag.piece, isOpp, app.letterMode, 0.85);
      ctx.restore();
    }
  }

  function renderHands() {
    const st = currentState();
    if (!st) return;
    const topColor = app.flipped ? 'b' : 'w';
    const botColor = app.flipped ? 'w' : 'b';
    el.komadaiTopLabel.textContent = topColor === 'b' ? '☗ 先手 持駒' : '☖ 後手 持駒';
    el.komadaiBottomLabel.textContent = botColor === 'b' ? '☗ 先手 持駒' : '☖ 後手 持駒';

    const fill = (container, color, isOppOriented) => {
      container.innerHTML = '';
      for (const type of ShogiRules.HAND_ORDER) {
        const cnt = st.hand[color][type] || 0;
        if (cnt <= 0) continue;
        const item = document.createElement('div');
        item.className = 'hand-item';
        if (app.selectedHand && app.selectedHand.color === color && app.selectedHand.type === type) {
          item.classList.add('selected');
        }
        const c = document.createElement('canvas');
        PieceAtlas.drawHandPieceCanvas(c, color, type, app.letterMode, isOppOriented);
        item.appendChild(c);
        if (cnt > 1) {
          const num = document.createElement('span');
          num.className = 'hand-count tabular';
          num.textContent = `×${cnt}`;
          item.appendChild(num);
        }
        item.addEventListener('click', () => onHandClick(color, type));
        container.appendChild(item);
      }
    };
    fill(el.handTop, topColor, true);
    fill(el.handBottom, botColor, false);
  }

  function renderPlayerCards() {
    const st = currentState();
    if (!st) return;
    const topColor = app.flipped ? 'b' : 'w';
    const botColor = app.flipped ? 'w' : 'b';
    const aiTag = app.backendMode === 'local_pwa' ? 'AI · 端末内蔵' : 'AI · ネイティブ最強';

    const infoFor = (c) => {
      if (app.mode === 'human_ai') {
        if (c === app.humanSide) return { name: `あなた (${c === 'b' ? '先手' : '後手'})`, role: '人間' };
        const engId = c === 'b' ? app.senteEngine : app.goteEngine;
        const eng = app.engines.find((e) => e.id === engId);
        return { name: eng ? eng.name : 'NeonShogi', role: aiTag };
      }
      if (app.mode === 'ai_ai') {
        const engId = c === 'b' ? app.senteEngine : app.goteEngine;
        const eng = app.engines.find((e) => e.id === engId);
        return { name: eng ? eng.name : engId, role: aiTag };
      }
      return { name: c === 'b' ? '先手 (検討)' : '後手 (検討)', role: '自由入力' };
    };

    const topI = infoFor(topColor), botI = infoFor(botColor);
    el.markTop.textContent = topColor === 'b' ? '☗' : '☖';
    el.markBottom.textContent = botColor === 'b' ? '☗' : '☖';
    el.nameTop.textContent = topI.name;
    el.roleTop.textContent = topI.role;
    el.nameBottom.textContent = botI.name;
    el.roleBottom.textContent = botI.role;

    el.cardTop.classList.toggle('active-turn', !app.gameOver && st.turn === topColor);
    el.cardBottom.classList.toggle('active-turn', !app.gameOver && st.turn === botColor);
    updateClockDisplay();
  }

  function updateEvalBar(scoreSenteCp, mateSente) {
    let pct = 50;
    let label = '+0';
    if (typeof mateSente === 'number') {
      pct = mateSente > 0 ? 99 : 1;
      label = mateSente > 0 ? `詰${Math.abs(mateSente)}` : `-詰${Math.abs(mateSente)}`;
    } else {
      const cp = scoreSenteCp || 0;
      pct = Math.max(2, Math.min(98, (1 / (1 + Math.exp(-cp / 600))) * 100));
      label = (cp >= 0 ? '+' : '') + cp;
    }
    el.evalFillSente.style.height = pct.toFixed(1) + '%';
    el.evalGoldLine.style.bottom = pct.toFixed(1) + '%';
    el.evalTopNum.textContent = (100 - pct).toFixed(0) + '%';
    el.evalBotNum.textContent = label;
    el.teleEval.textContent = label;
    el.teleWinrate.textContent = `先手勝率 ${pct.toFixed(1)}%`;
  }

  function renderKifuList() {
    el.kifuList.innerHTML = '';
    const addRow = (ply, moveText, timeStr, rv) => {
      const row = document.createElement('div');
      row.className = 'kifu-row' + (ply === app.viewPly ? ' current' : '');

      const badgeHtml = rv && rv.gradeLabel
        ? `<span class="kifu-badge ${rv.grade}">${rv.gradeLabel}</span>`
        : '<span></span>';

      row.innerHTML = `
        <span class="kifu-ply">${ply}</span>
        <span class="kifu-move">${moveText}</span>
        ${badgeHtml}
        <span class="kifu-time">${timeStr}</span>
      `;
      row.addEventListener('click', () => jumpToPly(ply));
      el.kifuList.appendChild(row);
    };
    addRow(0, '開始局面', '', null);
    for (let i = 0; i < app.moves.length; i++) {
      const m = app.moves[i];
      const rv = app.review.perPly[i + 1] || null;
      addRow(i + 1, m.ja || m.usi, m.timeSec ? `${m.timeSec}s` : '', rv);
    }
    // Scroll ONLY inside the kifu list container itself (never scroll ancestor viewport on mobile!)
    const cur = el.kifuList.querySelector('.current');
    if (cur && el.kifuList.offsetParent !== null) {
      const listRect = el.kifuList.getBoundingClientRect();
      const curRect = cur.getBoundingClientRect();
      if (curRect.top < listRect.top) {
        el.kifuList.scrollTop -= (listRect.top - curRect.top);
      } else if (curRect.bottom > listRect.bottom) {
        el.kifuList.scrollTop += (curRect.bottom - listRect.bottom);
      }
    }
  }

  // === Game Start & Move Execution ===
  function startNewGame(opts) {
    stopFullReview();
    stopAllEngines();
    cancelActiveAnim();
    hideGameOverBanner();
    closeMobilePanel();
    el.promoPopover.classList.add('hidden');
    app.pendingPromo = null;

    app.mode = opts.mode || app.mode;
    app.humanSide = opts.humanSide === 'rand' ? (Math.random() < 0.5 ? 'b' : 'w') : (opts.humanSide || 'b');
    app.senteEngine = opts.senteEngine || app.senteEngine;
    app.goteEngine = opts.goteEngine || app.goteEngine;
    app.startSfen = (opts.sfen && opts.sfen.trim()) ? opts.sfen.trim() : ShogiRules.START_SFEN;

    if (opts.timeConfig) {
      app.timeConfig = {
        b: { ...opts.timeConfig.b },
        w: { ...opts.timeConfig.w }
      };
    } else if (opts.presetId && TIME_PRESETS[opts.presetId]) {
      app.timeConfig = TIME_PRESETS[opts.presetId].build(app.humanSide);
    }

    app.timeLeft = {
      b: app.timeConfig.b.mainMs || 0,
      w: app.timeConfig.w.mainMs || 0
    };
    app.lastTickSec = { b: -1, w: -1 };

    app.flipped = (app.mode === 'human_ai' && app.humanSide === 'w');
    const init = ShogiRules.parseSfen(app.startSfen);
    app.states = [init];
    app.moves = [];
    app.evals = [0];
    app.viewPly = 0;
    app.isBranch = false;
    app.mainBackup = null;
    app.gameOver = false;
    app.gameResultText = '';
    app.candidates = [];
    app.pvPreviewMoves = null;
    app.review.perPly = {};
    app.review.positions = {};
    el.reviewSummary.classList.add('hidden');

    app.selectedSq = null;
    app.selectedHand = null;
    app.legalTargets = [];
    app.turnStartTs = Date.now();
    app.legalMovesCache = ShogiRules.generateLegalMoves(init);

    updateModeUI();
    updateTimeRuleSummary();
    if (app.metrics) BoardRenderer.renderBoard(el.canvasBoard, app.metrics, app.flipped);
    updateEvalBar(0, null);
    renderAll();

    EngineClient.send({ type: 'engine:newgame', engineId: app.senteEngine });
    if (app.goteEngine !== app.senteEngine) {
      EngineClient.send({ type: 'engine:newgame', engineId: app.goteEngine });
    }

    el.gameStatePill.textContent = app.mode === 'human_ai' ? '対局中' : (app.mode === 'ai_ai' ? 'AI観戦中' : '自由検討中');
    if (opts.announceStart) {
      ShogiAudio.playGameStart();
      ShogiVoice.speakEvent('start');
    }
    if (app.mode === 'human_ai' && init.turn !== app.humanSide) {
      setTimeout(() => triggerAiMove(), 240);
    } else if (app.mode === 'ai_ai') {
      app.aiLoopRunning = true;
      document.getElementById('btn-ai-toggle').textContent = '一時停止';
      setTimeout(() => triggerAiMove(), 240);
    }
  }

  function updateModeUI() {
    document.querySelectorAll('.mode-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === app.mode);
    });
    document.getElementById('human-controls').classList.toggle('hidden', app.mode !== 'human_ai');
    document.getElementById('spectator-controls').classList.toggle('hidden', app.mode !== 'ai_ai');
    document.getElementById('analysis-controls').classList.toggle('hidden', app.mode !== 'analysis');
  }

  function executeMove(mv, isAi, evalSenteCp) {
    const stBefore = currentState();
    const isBranchNeeded = (app.viewPly < app.states.length - 1);
    if (isBranchNeeded) {
      if (!app.isBranch) {
        app.mainBackup = {
          states: app.states.slice(),
          moves: app.moves.slice(),
          evals: app.evals.slice(),
          viewPly: app.viewPly
        };
        app.isBranch = true;
        el.gameStatePill.textContent = '分岐検討中';
      }
      app.states = app.states.slice(0, app.viewPly + 1);
      app.moves = app.moves.slice(0, app.viewPly);
      app.evals = app.evals.slice(0, app.viewPly + 1);
    }

    const spentMs = Math.max(0, Date.now() - app.turnStartTs);
    const mover = stBefore.turn;
    const cfg = app.timeConfig[mover];
    if (app.mode !== 'analysis' && !app.isBranch && cfg && cfg.type !== 'unlimited') {
      if (cfg.type === 'kiremake') {
        app.timeLeft[mover] = Math.max(0, app.timeLeft[mover] - spentMs);
      } else if (cfg.type === 'fischer') {
        app.timeLeft[mover] = Math.max(0, app.timeLeft[mover] - spentMs) + cfg.incMs;
      } else if (cfg.type === 'main_byo') {
        app.timeLeft[mover] = Math.max(0, app.timeLeft[mover] - spentMs);
      }
    }
    app.turnStartTs = Date.now();
    app.lastTickSec[mover] = -1;

    const ja = ShogiRules.formatMoveJa(stBefore, mv);
    const next = ShogiRules.applyMoveUnchecked(stBefore, mv);
    const isCheck = ShogiRules.isInCheck(next, next.turn);
    const isCapture = Boolean(next.lastMove.captured);
    const isPromote = Boolean(mv.promote);

    const prevEval = app.evals[app.evals.length - 1] || 0;
    const curEval = typeof evalSenteCp === 'number' ? evalSenteCp : prevEval;

    app.states.push(next);
    app.moves.push({ usi: mv.usi || ShogiRules.moveToUsi(mv), ja, timeSec: Math.max(1, Math.round(spentMs / 1000)) });
    app.evals.push(curEval);
    app.viewPly = app.states.length - 1;

    app.selectedSq = null;
    app.selectedHand = null;
    app.legalTargets = [];
    app.pvPreviewMoves = null;
    app.candidates = [];
    app.legalMovesCache = ShogiRules.generateLegalMoves(next);

    // 4-phase wrist-snap animation
    const m = app.metrics;
    const toPt = AiOverlay.sqToCenter(mv.to, m, app.flipped);
    let sx = toPt.x, sy = toPt.y - m.cellH * 0.6;
    let pieceObj;
    if (mv.drop) {
      const fromTop = (app.flipped ? mover === 'b' : mover === 'w');
      sx = fromTop ? m.padX * 0.5 : m.boardW - m.padX * 0.5;
      sy = fromTop ? m.padY : m.boardH - m.padY;
      pieceObj = { color: mover, type: mv.drop, promoted: false, seed: next.ply };
    } else {
      const frPt = AiOverlay.sqToCenter(mv.from, m, app.flipped);
      sx = frPt.x; sy = frPt.y;
      pieceObj = stBefore.board[mv.from];
    }
    const distCells = Math.hypot((toPt.x - sx) / m.cellW, (toPt.y - sy) / m.cellH);
    const dur = Math.max(165, Math.min(300, Math.round(195 + distCells * 14)));
    const isOpp = app.flipped ? (mover === 'b') : (mover === 'w');

    const isCheckmateNow = (app.legalMovesCache.length === 0 && !app.isBranch);
    app.activeAnim = {
      toIdx: mv.to,
      sx, sy, ex: toPt.x, ey: toPt.y,
      startTs: performance.now(),
      dur: (app.mode === 'ai_ai' && app.aiDelayMs < 350) ? Math.round(dur * 0.65) : dur,
      piece: pieceObj,
      isOpp,
      isPromote,
      isAi,
      impactFired: false,
      speechState: stBefore,
      speechMove: mv,
      isGameOver: isCheckmateNow,
      audioOpts: {
        pieceType: pieceObj.type,
        col: toPt.col,
        row: toPt.row,
        isDrop: Boolean(mv.drop),
        isCapture,
        isPromote,
        isCheck
      }
    };

    // Checkmate detection
    if (isCheckmateNow) {
      app.gameOver = true;
      app.aiLoopRunning = false;
      const winner = mover === 'b' ? '先手 (☗)' : '後手 (☖)';
      app.gameResultText = `詰み — ${winner}の勝ち`;
      el.gameStatePill.textContent = app.gameResultText;
      VfxCutin.showCutin('詰み', '終局', true, 1400);
      setTimeout(() => {
        if (app.mode === 'human_ai') {
          if (mover === app.humanSide) { ShogiAudio.playVictory(); ShogiVoice.speakEvent('win'); }
          else { ShogiAudio.playDefeat(); ShogiVoice.speakEvent('lose'); }
        } else {
          ShogiAudio.playEndgameBell();
          ShogiVoice.speakEvent('checkmate');
        }
      }, 260);
      showGameOverBanner(app.gameResultText);
      showToast(app.gameResultText);
    } else if (isCheck) {
      VfxCutin.showCutin('王手', '勝負', true, 720);
    } else if (isPromote && (pieceObj.type === 'R' || pieceObj.type === 'B')) {
      VfxCutin.showCutin(pieceObj.type === 'R' ? '龍成' : '馬成', '昇格', false, 620);
    } else if (Math.abs(curEval - prevEval) >= 380) {
      VfxCutin.showCutin('勝負手', '一閃', false, 820);
    }

    renderAll();

    if (!app.gameOver && !app.isBranch) {
      if (app.mode === 'human_ai' && next.turn !== app.humanSide) {
        setTimeout(() => triggerAiMove(), 220);
      } else if (app.mode === 'ai_ai' && app.aiLoopRunning) {
        setTimeout(() => { if (app.aiLoopRunning && !app.gameOver) triggerAiMove(); }, app.aiDelayMs);
      } else if (app.mode === 'analysis' && app.analyzing) {
        startInfiniteAnalysis();
      }
    } else if (app.isBranch && app.analyzing) {
      startInfiniteAnalysis();
    }
  }

  function buildUsiMovesList(upToPly) {
    const limit = typeof upToPly === 'number' ? upToPly : app.viewPly;
    const arr = [];
    for (let i = 0; i < limit; i++) arr.push(app.moves[i].usi);
    return arr;
  }

  function triggerAiMove() {
    if (app.gameOver || app.aiThinking || app.review.running) return;
    stopAllEngines();
    const st = currentState();
    const mover = st.turn;
    const engId = (mover === 'b') ? app.senteEngine : app.goteEngine;
    const sid = app.nextSearchId++;
    app.aiThinking = true;
    app.hinting = false;
    app.activeThinkEngine = engId;
    app.activeSearchId = sid;
    app.candidates = [];
    el.engineLiveStrip.textContent = 'AI 思考中...';

    // During actual game play: ALWAYS use MultiPV=1 and BookEnabled=true so openings are instant & play is strongest!
    const payload = {
      type: 'engine:go',
      engineId: engId,
      searchId: sid,
      position: app.startSfen === ShogiRules.START_SFEN ? 'startpos' : app.startSfen,
      moves: buildUsiMovesList(),
      multiPv: 1,
      bookEnabled: true
    };

    const cfg = app.timeConfig[mover];
    if (app.mode === 'ai_ai') {
      payload.byoyomiMs = app.aiThinkMs;
    } else if (!cfg || cfg.type === 'unlimited') {
      payload.byoyomiMs = (cfg && cfg.byoyomiMs) ? cfg.byoyomiMs : 3000;
    } else if (cfg.type === 'byoyomi') {
      payload.byoyomiMs = cfg.byoyomiMs;
    } else if (cfg.type === 'kiremake') {
      payload.btime = app.timeLeft.b;
      payload.wtime = app.timeLeft.w;
    } else if (cfg.type === 'main_byo') {
      payload.btime = app.timeLeft.b;
      payload.wtime = app.timeLeft.w;
      payload.byoyomiMs = cfg.byoyomiMs;
    } else if (cfg.type === 'fischer') {
      payload.btime = app.timeLeft.b;
      payload.wtime = app.timeLeft.w;
      payload.binc = app.timeConfig.b.incMs || 0;
      payload.winc = app.timeConfig.w.incMs || 0;
    }

    EngineClient.send(payload);
  }

  function startInfiniteAnalysis() {
    stopFullReview();
    stopAllEngines();
    const sid = app.nextSearchId++;
    app.analyzing = true;
    app.activeThinkEngine = 'neon-shogi';
    app.activeSearchId = sid;
    app.candidates = [];
    const btnAn = document.getElementById('btn-analyze-toggle');
    if (btnAn) btnAn.textContent = '検討停止';
    el.engineLiveStrip.textContent = '複数候補を深く解析中...';
    EngineClient.send({
      type: 'engine:go',
      engineId: 'neon-shogi',
      searchId: sid,
      position: app.startSfen === ShogiRules.START_SFEN ? 'startpos' : app.startSfen,
      moves: buildUsiMovesList(),
      multiPv: 3,
      bookEnabled: false,
      infinite: true
    });
  }

  function analyzeCurrentPositionOnce(ms) {
    stopFullReview();
    stopAllEngines();
    const sid = app.nextSearchId++;
    app.hinting = true;
    app.activeThinkEngine = 'neon-shogi';
    app.activeSearchId = sid;
    app.candidates = [];
    el.engineLiveStrip.textContent = 'AIおすすめ手を解析中...';
    EngineClient.send({
      type: 'engine:go',
      engineId: 'neon-shogi',
      searchId: sid,
      position: app.startSfen === ShogiRules.START_SFEN ? 'startpos' : app.startSfen,
      moves: buildUsiMovesList(),
      multiPv: 3,
      bookEnabled: false,
      movetimeMs: ms || 1400
    });
  }

  function stopAllEngines() {
    app.aiThinking = false;
    app.hinting = false;
    app.analyzing = false;
    app.activeSearchId = app.nextSearchId++;
    const btnAn = document.getElementById('btn-analyze-toggle');
    if (btnAn) btnAn.textContent = '無限検討';
    for (const e of app.engines) {
      if (e.running) EngineClient.send({ type: 'engine:stop', engineId: e.id });
    }
    if (app.backendMode === 'local_pwa') {
      EngineClient.send({ type: 'engine:stop', engineId: 'neon-shogi' });
    }
  }

  function jumpToPly(ply) {
    ply = Math.max(0, Math.min(app.states.length - 1, ply));
    if (ply === app.viewPly) return;
    if (!app.review.running) stopAllEngines();
    cancelActiveAnim();
    app.viewPly = ply;
    app.selectedSq = null;
    app.selectedHand = null;
    app.legalTargets = [];
    app.candidates = app.review.positions[ply] ? app.review.positions[ply].slice() : [];
    app.pvPreviewMoves = null;
    app.legalMovesCache = ShogiRules.generateLegalMoves(currentState());
    updateEvalBar(app.evals[ply] || 0, null);
    renderAll();
    if (app.mode === 'analysis' && app.analyzing) startInfiniteAnalysis();
  }

  // === Post-Game Full AI Review (Batch Analysis of Every Move!) ===
  function classifyMoveDelta(deltaMover, isBestMatch) {
    if (isBestMatch) return { grade: 'best', label: '★最善' };
    if (deltaMover >= -45) return { grade: 'best', label: '◎好手' };
    if (deltaMover >= -140) return { grade: 'inaccuracy', label: '・妥当' };
    if (deltaMover >= -290) return { grade: 'inaccuracy', label: '？！疑問' };
    if (deltaMover >= -550) return { grade: 'mistake', label: '？緩手' };
    return { grade: 'blunder', label: '？？悪手' };
  }

  function evaluatePositionAsync(plyIndex, movetimeMs) {
    return new Promise((resolve) => {
      const sid = app.nextSearchId++;
      app.activeThinkEngine = 'neon-shogi';
      app.activeSearchId = sid;
      app.review.pendingCandidates = [];
      app.review.pendingResolve = (bestmove) => {
        const cands = app.review.pendingCandidates.filter(Boolean);
        app.review.pendingResolve = null;
        resolve({ bestmove, candidates: cands });
      };

      EngineClient.send({
        type: 'engine:go',
        engineId: 'neon-shogi',
        searchId: sid,
        position: app.startSfen === ShogiRules.START_SFEN ? 'startpos' : app.startSfen,
        moves: buildUsiMovesList(plyIndex),
        multiPv: 3,
        bookEnabled: false,
        movetimeMs
      });
    });
  }

  async function runFullGameReview() {
    if (app.moves.length === 0) {
      showToast('まだ棋譜がありません。対局してから感想戦を開いてください。');
      return;
    }
    if (app.review.running) return;

    stopAllEngines();
    switchSideTab('review');

    const perMoveMs = parseInt(document.getElementById('review-speed-select').value, 10) || 700;
    const total = app.moves.length;

    app.review.running = true;
    app.review.cancelled = false;
    app.review.totalPlies = total;
    app.review.currentPly = 0;
    app.review.perPly = {};
    app.review.positions = {};

    el.reviewProgress.classList.remove('hidden');
    el.reviewProgressFill.style.width = '0%';
    el.reviewProgressText.textContent = `全${total}手をAIが順番に分析しています...`;

    // Analyze ply 0..total (at each ply i, evaluate best moves from state[i])
    const posBestEval = new Array(total + 1).fill(0);
    for (let ply = 0; ply <= total; ply++) {
      if (app.review.cancelled) break;
      app.review.currentPly = ply;
      const pct = Math.round((ply / (total + 1)) * 100);
      el.reviewProgressFill.style.width = `${pct}%`;
      el.reviewProgressText.textContent = `AI感想戦 分析中: ${ply} / ${total}手目`;

      const res = await evaluatePositionAsync(ply, perMoveMs);
      if (app.review.cancelled) break;

      const cands = res.candidates;
      app.review.positions[ply] = cands;

      let bestEvalSente = app.evals[ply] || 0;
      if (cands[0] && typeof cands[0].scoreCp === 'number') {
        bestEvalSente = cands[0].scoreCp;
      }
      posBestEval[ply] = bestEvalSente;
      app.evals[ply] = bestEvalSente;

      // Grade move (ply - 1 -> ply) now that we know both before & after eval!
      if (ply >= 1) {
        const stBefore = app.states[ply - 1];
        const mover = stBefore.turn;
        const played = app.moves[ply - 1];
        const beforeCands = app.review.positions[ply - 1] || [];
        const bestCand = beforeCands[0];
        const bestUsi = bestCand && bestCand.pv && bestCand.pv[0] ? bestCand.pv[0] : played.usi;
        let bestJa = played.ja;
        if (bestUsi) {
          const parsedBest = ShogiRules.parseUsiMove(stBefore, bestUsi);
          if (parsedBest) bestJa = ShogiRules.formatMoveJa(stBefore, parsedBest);
        }

        const beforeSente = posBestEval[ply - 1];
        const afterSente = posBestEval[ply];
        const deltaMover = mover === 'b' ? (afterSente - beforeSente) : (beforeSente - afterSente);
        const isBestMatch = (bestUsi === played.usi);
        const cls = classifyMoveDelta(deltaMover, isBestMatch);

        app.review.perPly[ply] = {
          ply,
          mover,
          playedUsi: played.usi,
          playedJa: played.ja,
          bestUsi,
          bestJa,
          beforeEvalSente: beforeSente,
          afterEvalSente: afterSente,
          deltaMover,
          grade: cls.grade,
          gradeLabel: cls.label,
          beforeCandidates: beforeCands
        };
      }

      EvalGraph.draw(el.evalGraphCanvas, app.evals, app.viewPly, app.review.perPly);
      renderKifuList();
    }

    app.review.running = false;
    el.reviewProgress.classList.add('hidden');
    if (!app.review.cancelled) {
      renderReviewSummary();
      showToast('全手のAI感想戦が完了しました！');
      // Jump to worst blunder or current ply to immediately show helpful advice
      renderAll();
    }
  }

  function stopFullReview() {
    if (!app.review.running) return;
    app.review.cancelled = true;
    app.review.running = false;
    if (app.review.pendingResolve) {
      const fn = app.review.pendingResolve;
      app.review.pendingResolve = null;
      fn(null);
    }
    el.reviewProgress.classList.add('hidden');
    stopAllEngines();
  }

  function renderReviewSummary() {
    let bTotal = 0, bGood = 0, wTotal = 0, wGood = 0, badCount = 0;
    const turning = [];

    for (let ply = 1; ply <= app.moves.length; ply++) {
      const rv = app.review.perPly[ply];
      if (!rv) continue;
      const goodScore = rv.grade === 'best' ? 1 : (rv.deltaMover >= -140 ? 0.7 : (rv.deltaMover >= -290 ? 0.35 : 0));
      if (rv.mover === 'b') { bTotal++; bGood += goodScore; }
      else { wTotal++; wGood += goodScore; }

      if (rv.grade === 'blunder' || rv.grade === 'mistake') {
        badCount++;
        turning.push(rv);
      }
    }

    el.sumAccB.textContent = bTotal > 0 ? `${Math.round((bGood / bTotal) * 100)}%` : '-';
    el.sumAccW.textContent = wTotal > 0 ? `${Math.round((wGood / wTotal) * 100)}%` : '-';
    el.sumBlunders.textContent = `${badCount}手`;

    turning.sort((a, b) => a.deltaMover - b.deltaMover);
    el.turningPoints.innerHTML = '';
    const topBad = turning.slice(0, 4);
    if (topBad.length === 0) {
      el.turningPoints.innerHTML = '<span style="font-size:11px;color:#7CE8B9;">大きな悪手はなく、とても引き締まった好局でした！</span>';
    } else {
      for (const rv of topBad) {
        const btn = document.createElement('button');
        btn.className = 'tp-chip';
        btn.textContent = `${rv.ply}手目 ${rv.playedJa} (${rv.deltaMover})`;
        btn.addEventListener('click', () => {
          // Jump to ply - 1 (before the mistake) so the AI arrow immediately shows the better move!
          jumpToPly(Math.max(0, rv.ply - 1));
          showToast(`${rv.ply}手目の局面：AIおすすめは「${rv.bestJa}」でした`);
        });
        el.turningPoints.appendChild(btn);
      }
    }
    el.reviewSummary.classList.remove('hidden');
  }

  function renderAdviceForCurrentPly() {
    const ply = app.viewPly;
    const rvCur = app.review.perPly[ply];
    const rvNext = app.review.perPly[ply + 1];
    const cands = getDisplayCandidatesForCurrentPly();

    el.adviceGradeBadge.className = 'grade-badge hidden';

    if (rvNext && rvNext.bestJa) {
      // Looking at the position RIGHT BEFORE a reviewed move -> show direct recommendation!
      el.adviceTitle.textContent = `第${ply + 1}手のアドバイス（${rvNext.mover === 'b' ? '先手' : '後手'}番）`;
      el.adviceGradeBadge.className = `grade-badge kifu-badge ${rvNext.grade}`;
      el.adviceGradeBadge.textContent = rvNext.gradeLabel;

      if (rvNext.bestUsi === rvNext.playedUsi) {
        el.adviceBody.innerHTML = `実戦の <b>${rvNext.playedJa}</b> はAIの第1候補と完全一致する素晴らしい最善手です！下の候補手から別の変化も試せます。`;
      } else if (rvNext.deltaMover <= -150) {
        el.adviceBody.innerHTML = `実戦は <b>${rvNext.playedJa}</b> でしたが、ここでは <b>${rvNext.bestJa}</b> がAIのおすすめです（実戦より <b>+${Math.abs(rvNext.deltaMover)}点</b> 有利）。下の「試す」ボタンで盤面を動かせます！`;
      } else {
        el.adviceBody.innerHTML = `実戦の <b>${rvNext.playedJa}</b> も有力ですが、AIの最有力候補は <b>${rvNext.bestJa}</b> です。候補手にカーソルを合わせると盤面に矢印が出ます。`;
      }
      return;
    }

    if (rvCur && rvCur.bestJa) {
      el.adviceTitle.textContent = `第${ply}手 ${rvCur.playedJa} の評価`;
      el.adviceGradeBadge.className = `grade-badge kifu-badge ${rvCur.grade}`;
      el.adviceGradeBadge.textContent = rvCur.gradeLabel;
      if (rvCur.bestUsi === rvCur.playedUsi) {
        el.adviceBody.innerHTML = `<b>${rvCur.playedJa}</b> はAI推奨の最善手でした！`;
      } else {
        el.adviceBody.innerHTML = `直前の手 <b>${rvCur.playedJa}</b>（形勢差 ${rvCur.deltaMover >= 0 ? '+' : ''}${rvCur.deltaMover}）。1手戻ると、AIおすすめ手 <b>${rvCur.bestJa}</b> を盤面の矢印で確認できます。`;
      }
      return;
    }

    if (cands && cands.length > 0 && cands[0].pv && cands[0].pv.length > 0) {
      const st = currentState();
      const topMove = ShogiRules.parseUsiMove(st, cands[0].pv[0]);
      const topJa = topMove ? ShogiRules.formatMoveJa(st, topMove) : cands[0].pv[0];
      const scStr = typeof cands[0].scoreMate === 'number'
        ? (cands[0].scoreMate > 0 ? `先手詰み(${Math.abs(cands[0].scoreMate)}手)` : `後手詰み(${Math.abs(cands[0].scoreMate)}手)`)
        : `先手 ${(cands[0].scoreCp >= 0 ? '+' : '') + (cands[0].scoreCp || 0)}`;
      el.adviceTitle.textContent = `現在局面のAIおすすめ手`;
      el.adviceBody.innerHTML = `AIの第1推奨手は <b>${topJa}</b>（評価値 ${scStr}）です。候補手にカーソルを合わせると読み筋の矢印が表示され、「試す」でそのまま指し継げます。`;
      return;
    }

    el.adviceTitle.textContent = 'AIワンポイント解説';
    el.adviceBody.textContent = '「この対局を全手分析」または「現在局面を解析」を押すと、AIがいろんな候補手を調べておすすめの手を分かりやすく教えてくれます。';
  }

  function isMovePlausibleOnState(st, mv) {
    if (!mv || !Number.isInteger(mv.to) || mv.to < 0 || mv.to >= 81) return false;
    if (mv.drop) return !st.board[mv.to] && (st.hand[st.turn][mv.drop] || 0) > 0;
    if (!Number.isInteger(mv.from) || mv.from < 0 || mv.from >= 81) return false;
    const p = st.board[mv.from];
    return Boolean(p && p.color === st.turn);
  }

  function renderPvList() {
    el.pvList.innerHTML = '';
    const cands = getDisplayCandidatesForCurrentPly();
    if (!cands || cands.length === 0) {
      el.pvList.innerHTML = '<div class="pv-empty">解析するとAIのおすすめ手順がここに3つ表示されます</div>';
      return;
    }

    const st = currentState();
    for (let i = 0; i < Math.min(3, cands.length); i++) {
      const c = cands[i];
      if (!c || !c.pv || c.pv.length === 0) continue;
      let tmp = ShogiRules.cloneState(st);
      const jaList = [];
      let firstMoveObj = null;
      for (let k = 0; k < Math.min(6, c.pv.length); k++) {
        const pm = ShogiRules.parseUsiMove(tmp, c.pv[k]);
        if (!isMovePlausibleOnState(tmp, pm)) break;
        if (k === 0) firstMoveObj = pm;
        jaList.push(ShogiRules.formatMoveJa(tmp, pm));
        tmp = ShogiRules.applyMoveUnchecked(tmp, pm);
      }

      const row = document.createElement('div');
      row.className = 'pv-row';
      const scStr = typeof c.scoreMate === 'number'
        ? (c.scoreMate > 0 ? `詰${Math.abs(c.scoreMate)}` : `-詰${Math.abs(c.scoreMate)}`)
        : ((c.scoreCp >= 0 ? '+' : '') + (c.scoreCp || 0));
      const rankClass = i === 1 ? 'r2' : (i === 2 ? 'r3' : '');
      row.innerHTML = `
        <span class="pv-rank ${rankClass}">${i + 1}</span>
        <span class="pv-score tabular">${scStr}</span>
        <span class="pv-moves"></span>
        <button type="button" class="pv-try-btn" title="この手を実際に盤面で指してみる">試す</button>
      `;
      row.querySelector('.pv-moves').textContent = jaList.join(' ');
      row.addEventListener('mouseenter', () => {
        app.pvPreviewMoves = c.pv;
        if (app.metrics) AiOverlay.renderAiArrows(el.svgAiViz, app.metrics, cands, app.flipped, true, app.pvPreviewMoves);
      });
      row.addEventListener('mouseleave', () => {
        app.pvPreviewMoves = null;
        if (app.metrics) AiOverlay.renderAiArrows(el.svgAiViz, app.metrics, cands, app.flipped, app.vizEnabled, null);
      });
      row.querySelector('.pv-try-btn').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!firstMoveObj) return;
        const legal = app.legalMovesCache.find((m) => m.usi === firstMoveObj.usi);
        if (!legal) return;
        stopFullReview();
        stopAllEngines();
        app.pvPreviewMoves = null;
        executeMove(legal, false, c.scoreCp);
        showToast(`AI候補手「${jaList[0]}」を試しました（「本譜へ戻る」で元に戻せます）`);
      });
      el.pvList.appendChild(row);
    }
  }

  // === Board Interaction (Click + Drag & Drop + Inline Promotion) ===
  function canHumanInteract() {
    if (app.pendingPromo || app.review.running) return false;
    if (app.mode === 'analysis' || app.isBranch || app.gameOver) return true;
    if (app.mode === 'human_ai') {
      if (app.aiThinking) return false;
      if (app.viewPly !== app.states.length - 1) return true; // allow trying moves during post-viewing as branch!
      return currentState().turn === app.humanSide;
    }
    return false;
  }

  function clientToSquare(clientX, clientY) {
    if (!app.metrics) return null;
    const rect = el.layerHit.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const m = app.metrics;
    const x = (clientX - rect.left) * (m.boardW / rect.width);
    const y = (clientY - rect.top) * (m.totalH / rect.height);
    const col = Math.floor((x - m.padX) / m.cellW);
    const row = Math.floor((y - m.padY) / m.cellH);
    if (col < 0 || col > 8 || row < 0 || row > 8) return null;
    const f = app.flipped ? col : (8 - col);
    const r = app.flipped ? (8 - row) : row;
    return { idx: r * 9 + f, x, y };
  }

  function onHandClick(color, type) {
    if (!canHumanInteract()) return;
    const st = currentState();
    if (!st || st.turn !== color) return;
    if (app.selectedHand && app.selectedHand.color === color && app.selectedHand.type === type) {
      app.selectedHand = null;
      app.legalTargets = [];
    } else {
      app.selectedSq = null;
      app.selectedHand = { color, type };
      app.legalTargets = app.legalMovesCache.filter((mv) => mv.drop === type);
      ShogiAudio.playSelect();
    }
    renderAll();
  }

  function tryCompleteMove(toIdx) {
    const matching = app.legalTargets.filter((mv) => mv.to === toIdx);
    if (matching.length === 0) return false;
    if (matching.length === 1) {
      executeMove(matching[0], false);
      return true;
    }
    const st = currentState();
    const mvPro = matching.find((x) => x.promote);
    const mvNo = matching.find((x) => !x.promote);
    showPromoPopover(toIdx, st.board[mvPro.from], mvPro, mvNo);
    return true;
  }

  function showPromoPopover(toIdx, piece, mvPro, mvNo) {
    app.pendingPromo = { mvPro, mvNo };
    const pt = AiOverlay.sqToCenter(toIdx, app.metrics, app.flipped);
    const pop = el.promoPopover;
    pop.innerHTML = '';

    const makeBtn = (label, isPro, mv) => {
      const btn = document.createElement('button');
      btn.className = 'promo-choice';
      const c = document.createElement('canvas');
      c.style.width = '40px'; c.style.height = '44px';
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.round(40 * dpr); c.height = Math.round(44 * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      PieceAtlas.drawPieceDirect(ctx, 20, 22, 38, 42, { ...piece, promoted: isPro }, false, app.letterMode, 0);
      const sp = document.createElement('span');
      sp.textContent = label;
      btn.appendChild(c);
      btn.appendChild(sp);
      btn.addEventListener('click', () => {
        pop.classList.add('hidden');
        app.pendingPromo = null;
        executeMove(mv, false);
      });
      return btn;
    };

    pop.appendChild(makeBtn('成る', true, mvPro));
    pop.appendChild(makeBtn('不成', false, mvNo));

    const clampedX = Math.max(85, Math.min(app.metrics.boardW - 85, pt.x));
    const clampedY = Math.max(55, Math.min(app.metrics.boardH - 55, pt.y));
    pop.style.left = clampedX + 'px';
    pop.style.top = clampedY + 'px';
    pop.classList.remove('hidden');
  }

  el.layerHit.addEventListener('pointerdown', (e) => {
    if (app.pendingPromo) {
      el.promoPopover.classList.add('hidden');
      app.pendingPromo = null;
      return;
    }
    if (!canHumanInteract()) return;
    const hit = clientToSquare(e.clientX, e.clientY);
    if (!hit) return;

    const st = currentState();
    if (!st) return;
    if ((app.selectedSq !== null || app.selectedHand !== null) && tryCompleteMove(hit.idx)) {
      return;
    }

    const p = st.board[hit.idx];
    if (p && p.color === st.turn) {
      app.selectedHand = null;
      app.selectedSq = hit.idx;
      app.legalTargets = app.legalMovesCache.filter((mv) => mv.from === hit.idx);
      app.drag = { fromSq: hit.idx, piece: p, startX: hit.x, startY: hit.y, x: hit.x, y: hit.y, active: false };
      ShogiAudio.playSelect();
      renderAll();
    } else {
      app.selectedSq = null;
      app.selectedHand = null;
      app.legalTargets = [];
      renderAll();
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (!app.drag) return;
    const rect = el.layerHit.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (app.metrics.boardW / rect.width);
    const y = (e.clientY - rect.top) * (app.metrics.totalH / rect.height);
    if (!app.drag.active && Math.hypot(x - app.drag.startX, y - app.drag.startY) > 7) {
      app.drag.active = true;
    }
    if (app.drag.active) {
      app.drag.x = x;
      app.drag.y = y;
      renderPiecesLayer();
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (!app.drag) return;
    const wasActive = app.drag.active;
    app.drag = null;
    if (wasActive) {
      const hit = clientToSquare(e.clientX, e.clientY);
      if (hit && hit.idx !== app.selectedSq) {
        tryCompleteMove(hit.idx);
      }
      renderPiecesLayer();
    }
  });

  // === Server / Local Worker Message Handling ===
  function onServerMessage(msg) {
    if (msg.type === 'engines:list') {
      app.engines = msg.engines || [];
      refreshEngineSelectors();
      renderPlayerCards();
      return;
    }
    if (msg.type === 'usi:options') {
      const idx = app.engines.findIndex((e) => e.id === msg.engineId);
      if (idx >= 0) {
        app.engines[idx].name = msg.name;
        app.engines[idx].author = msg.author;
        app.engines[idx].options = msg.options;
        app.engines[idx].ready = true;
      }
      refreshEngineSelectors();
      if (msg.engineId === 'neon-shogi') renderUsiOptionsUi(msg.options || []);
      renderPlayerCards();
      return;
    }
    if (msg.type === 'usi:raw') {
      appendUsiLog(msg.direction, `[${msg.engineId}] ${msg.line}`);
      return;
    }
    if (msg.type === 'engine:error') {
      showToast(`エンジンエラー: ${msg.message}`);
      app.aiThinking = false;
      return;
    }
    if (msg.type === 'engine:info') {
      handleEngineInfo(msg);
      return;
    }
    if (msg.type === 'engine:bestmove') {
      handleEngineBestmove(msg);
    }
  }

  function handleEngineInfo(info) {
    if (info.engineId !== app.activeThinkEngine || info.searchId !== app.activeSearchId) return;
    const targetPly = app.review.running ? app.review.currentPly : app.viewPly;
    const st = app.states[targetPly];
    if (!st) return;
    const isSente = st.turn === 'b';
    const mpv = Math.max(1, info.multipv || 1);

    let senteCp = null;
    let senteMate = null;
    if (typeof info.scoreMate === 'number' && Number.isFinite(info.scoreMate)) {
      senteMate = isSente ? info.scoreMate : -info.scoreMate;
      senteCp = senteMate > 0 ? 30000 : -30000;
    } else if (typeof info.scoreCp === 'number' && Number.isFinite(info.scoreCp)) {
      senteCp = isSente ? info.scoreCp : -info.scoreCp;
    }

    const candEntry = (!info.bound && info.pv && info.pv.length > 0)
      ? { multipv: mpv, scoreCp: senteCp, scoreMate: senteMate, depth: info.depth, pv: info.pv }
      : null;

    if (app.review.running) {
      if (candEntry) app.review.pendingCandidates[mpv - 1] = candEntry;
      return;
    }

    if (candEntry) {
      app.candidates[mpv - 1] = candEntry;
    }

    if (mpv === 1) {
      if (!info.bound && senteCp !== null) updateEvalBar(senteCp, senteMate);
      if (Number.isFinite(info.depth)) el.teleDepth.textContent = `${info.depth}/${info.seldepth || info.depth}`;
      if (Number.isFinite(info.nps)) el.teleNps.textContent = info.nps >= 1000000 ? `${(info.nps / 1000000).toFixed(2)}M` : `${Math.round(info.nps / 1000)}k`;
      if (Number.isFinite(info.nodes)) el.teleNodes.textContent = `${info.nodes >= 1000000 ? (info.nodes / 1000000).toFixed(1) + 'M' : Math.round(info.nodes / 1000) + 'k'} / ${((info.timeMs || 0) / 1000).toFixed(1)}s`;
      if (Number.isFinite(info.depth)) el.engineLiveStrip.textContent = `読み深さ ${info.depth}手 · ${el.teleNps.textContent} NPS`;
    }

    const now = performance.now();
    if (now - app.lastArrowUpdateTs >= 130) {
      app.lastArrowUpdateTs = now;
      if (!app.aiThinking) {
        renderPvList();
        renderAdviceForCurrentPly();
        if (app.metrics) AiOverlay.renderAiArrows(el.svgAiViz, app.metrics, app.candidates, app.flipped, app.vizEnabled, app.pvPreviewMoves);
      }
    }
  }

  function handleEngineBestmove(msg) {
    if (msg.engineId !== app.activeThinkEngine || msg.searchId !== app.activeSearchId) return;

    if (app.review.running && app.review.pendingResolve) {
      app.review.pendingResolve(msg.bestmove);
      return;
    }

    if (app.hinting) {
      app.hinting = false;
      app.review.positions[app.viewPly] = app.candidates.slice();
      el.engineLiveStrip.textContent = `AI解析完了`;
      renderPvList();
      renderAdviceForCurrentPly();
      if (app.metrics) AiOverlay.renderAiArrows(el.svgAiViz, app.metrics, app.candidates, app.flipped, true, null);
      return;
    }

    if (!app.aiThinking) return;
    app.aiThinking = false;
    el.engineLiveStrip.textContent = `着手完了`;

    if (msg.bestmove === 'resign') {
      app.gameOver = true;
      app.aiLoopRunning = false;
      const loser = currentState().turn === 'b' ? '先手' : '後手';
      app.gameResultText = `${loser}投了 — あなたの勝ち！`;
      el.gameStatePill.textContent = app.gameResultText;
      VfxCutin.showCutin('投了', '終局', false, 1200);
      ShogiAudio.playVictory();
      ShogiVoice.speakEvent('win');
      showGameOverBanner(app.gameResultText);
      return;
    }
    if (msg.bestmove === 'win') {
      app.gameOver = true;
      app.aiLoopRunning = false;
      app.gameResultText = '入玉宣言勝ち';
      el.gameStatePill.textContent = app.gameResultText;
      VfxCutin.showCutin('入玉勝', '宣言', false, 1300);
      ShogiAudio.playDefeat();
      ShogiVoice.speakEvent('lose');
      showGameOverBanner(app.gameResultText);
      return;
    }

    const legalMatch = app.legalMovesCache.find((m) => m.usi === msg.bestmove);
    if (!legalMatch) {
      showToast(`不正な手を受信: ${msg.bestmove}`);
      return;
    }
    const evalSente = (app.candidates[0] && typeof app.candidates[0].scoreCp === 'number')
      ? app.candidates[0].scoreCp : (app.evals[app.evals.length - 1] || 0);
    executeMove(legalMatch, true, evalSente);
  }

  function appendUsiLog(dir, text) {
    const line = document.createElement('div');
    line.className = `usi-line ${dir}`;
    line.textContent = `${dir === 'out' ? '>>' : '<<'} ${text}`;
    el.usiConsole.appendChild(line);
    while (el.usiConsole.childNodes.length > 160) el.usiConsole.removeChild(el.usiConsole.firstChild);
    el.usiConsole.scrollTop = el.usiConsole.scrollHeight;
  }

  function refreshEngineSelectors() {
    const sSel = document.getElementById('ng-sente-engine');
    const gSel = document.getElementById('ng-gote-engine');
    const listDiv = document.getElementById('usi-engine-list');
    sSel.innerHTML = ''; gSel.innerHTML = ''; listDiv.innerHTML = '';
    for (const e of app.engines) {
      sSel.add(new Option(e.name || e.label, e.id));
      gSel.add(new Option(e.name || e.label, e.id));

      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:var(--bg-void);border:1px solid var(--gold-hairline);border-radius:4px;';
      const left = document.createElement('span');
      left.innerHTML = `<b></b> <small style="color:var(--washi-muted)"></small>`;
      left.querySelector('b').textContent = e.name || e.label;
      left.querySelector('small').textContent = `(${e.id})`;
      const right = document.createElement('span');
      right.style.cssText = `font-size:11px;color:${e.ready ? 'var(--gold-bright)' : 'var(--washi-muted)'}`;
      right.textContent = e.ready ? 'Ready' : '待機';
      row.appendChild(left);
      row.appendChild(right);
      listDiv.appendChild(row);
    }
    if (app.engines.some((e) => e.id === app.senteEngine)) sSel.value = app.senteEngine;
    if (app.engines.some((e) => e.id === app.goteEngine)) gSel.value = app.goteEngine;
  }

  function renderUsiOptionsUi(options) {
    const box = document.getElementById('usi-options-container');
    box.innerHTML = '';
    for (const opt of options) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px;padding:4px 6px;background:var(--bg-void);border-radius:4px;';
      const lbl = document.createElement('span');
      lbl.textContent = opt.name;
      row.appendChild(lbl);

      if (opt.type === 'check') {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(opt.default);
        cb.addEventListener('change', () => {
          EngineClient.send({ type: 'usi:setoption', engineId: 'neon-shogi', name: opt.name, value: cb.checked ? 'true' : 'false' });
          showToast(`${opt.name} = ${cb.checked}`);
        });
        row.appendChild(cb);
      } else if (opt.type === 'spin') {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.min = opt.min; inp.max = opt.max; inp.value = opt.default;
        inp.style.width = '90px';
        inp.addEventListener('change', () => {
          EngineClient.send({ type: 'usi:setoption', engineId: 'neon-shogi', name: opt.name, value: inp.value });
          showToast(`${opt.name} = ${inp.value}`);
        });
        row.appendChild(inp);
      } else {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = opt.default || '';
        inp.style.width = '180px';
        inp.addEventListener('change', () => {
          EngineClient.send({ type: 'usi:setoption', engineId: 'neon-shogi', name: opt.name, value: inp.value });
        });
        row.appendChild(inp);
      }
      box.appendChild(row);
    }
  }

  // === New Game Modal Time Control Helpers ===
  function syncSideTimeInputVisibility(prefix) {
    const type = document.getElementById(`tc-${prefix}-type`).value;
    const mainWrap = document.getElementById(`tc-${prefix}-main-wrap`);
    const subWrap = document.getElementById(`tc-${prefix}-sub-wrap`);
    const subLbl = document.getElementById(`tc-${prefix}-sub-lbl`);

    if (type === 'unlimited') {
      mainWrap.classList.add('hidden');
      subWrap.classList.remove('hidden');
      subLbl.textContent = 'AI上限(秒)';
    } else if (type === 'byoyomi') {
      mainWrap.classList.add('hidden');
      subWrap.classList.remove('hidden');
      subLbl.textContent = '秒読み(秒)';
    } else if (type === 'kiremake') {
      mainWrap.classList.remove('hidden');
      subWrap.classList.add('hidden');
    } else if (type === 'main_byo') {
      mainWrap.classList.remove('hidden');
      subWrap.classList.remove('hidden');
      subLbl.textContent = '秒読み(秒)';
    } else if (type === 'fischer') {
      mainWrap.classList.remove('hidden');
      subWrap.classList.remove('hidden');
      subLbl.textContent = '1手加算(秒)';
    }
  }

  function applyTimeConfigToModal(tc) {
    for (const [side, prefix] of [['b', 'b'], ['w', 'w']]) {
      const cfg = tc[side];
      document.getElementById(`tc-${prefix}-type`).value = cfg.type;
      document.getElementById(`tc-${prefix}-main`).value = Math.max(0, Math.round((cfg.mainMs || 0) / 60000));
      const subMs = cfg.type === 'fischer' ? cfg.incMs : cfg.byoyomiMs;
      document.getElementById(`tc-${prefix}-sub`).value = Math.max(1, Math.round((subMs || 5000) / 1000));
      syncSideTimeInputVisibility(prefix);
    }
  }

  function readTimeConfigFromModal() {
    const readSide = (prefix) => {
      const type = document.getElementById(`tc-${prefix}-type`).value;
      const mainMin = Math.max(0, parseInt(document.getElementById(`tc-${prefix}-main`).value, 10) || 0);
      const subSec = Math.max(1, parseInt(document.getElementById(`tc-${prefix}-sub`).value, 10) || 5);
      return {
        type,
        mainMs: (type === 'kiremake' || type === 'main_byo' || type === 'fischer') ? mainMin * 60000 : 0,
        byoyomiMs: (type === 'byoyomi' || type === 'main_byo' || type === 'unlimited') ? subSec * 1000 : 0,
        incMs: type === 'fischer' ? subSec * 1000 : 0
      };
    };
    return { b: readSide('b'), w: readSide('w') };
  }

  function openNewGameModal() {
    document.getElementById('ng-mode').value = app.mode;
    document.getElementById('ng-side').value = app.humanSide;
    applyTimeConfigToModal(app.timeConfig);
    document.getElementById('modal-newgame').classList.add('open');
  }

  function returnToMainBranch() {
    if (!app.isBranch || !app.mainBackup) return;
    stopAllEngines();
    app.states = app.mainBackup.states;
    app.moves = app.mainBackup.moves;
    app.evals = app.mainBackup.evals;
    app.viewPly = app.mainBackup.viewPly;
    app.isBranch = false;
    app.mainBackup = null;
    el.gameStatePill.textContent = app.gameOver ? app.gameResultText : '本譜へ復帰';
    app.legalMovesCache = ShogiRules.generateLegalMoves(currentState());
    renderAll();
    showToast('本譜に戻りました');
  }

  // === Event Bindings ===
  function bindEvents() {
    window.addEventListener('resize', () => {
      if (app.resizeTimer) clearTimeout(app.resizeTimer);
      app.resizeTimer = setTimeout(() => {
        cancelActiveAnim();
        el.promoPopover.classList.add('hidden');
        app.pendingPromo = null;
        resizeAll();
      }, 120);
    });
    setInterval(updateClockDisplay, 200);

    // Header mode tabs
    document.getElementById('mode-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-tab');
      if (!btn) return;
      stopFullReview();
      stopAllEngines();
      app.aiLoopRunning = false;
      app.mode = btn.dataset.mode;
      updateModeUI();
      updateTimeRuleSummary();
      renderPlayerCards();
      if (app.mode === 'analysis') switchSideTab('review');
    });

    // Right side panel tabs
    document.getElementById('side-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.side-tab');
      if (!btn) return;
      switchSideTab(btn.dataset.panel);
    });

    document.getElementById('btn-open-review-panel').addEventListener('click', () => {
      switchSideTab('review');
      if (app.moves.length > 0 && Object.keys(app.review.perPly).length === 0 && app.gameOver) {
        runFullGameReview();
      } else {
        analyzeCurrentPositionOnce(1200);
      }
    });
    document.getElementById('btn-open-review-from-spec').addEventListener('click', () => switchSideTab('review'));
    document.getElementById('btn-open-review-from-ana').addEventListener('click', () => switchSideTab('review'));

    document.getElementById('btn-postgame-review').addEventListener('click', () => {
      openMobilePanel('review');
      switchSideTab('review');
      runFullGameReview();
    });
    document.getElementById('btn-postgame-rematch').addEventListener('click', () => {
      startNewGame({ mode: app.mode, humanSide: app.humanSide, timeConfig: app.timeConfig, announceStart: true });
    });

    document.getElementById('btn-run-full-review').addEventListener('click', () => runFullGameReview());
    document.getElementById('btn-stop-review').addEventListener('click', () => {
      stopFullReview();
      showToast('全手分析を中断しました');
    });
    document.getElementById('btn-analyze-current').addEventListener('click', () => {
      analyzeCurrentPositionOnce(1600);
      showToast('現在の局面をAIが解析中...');
    });

    // Header actions
    document.getElementById('btn-time-pill').addEventListener('click', openNewGameModal);
    document.getElementById('btn-newgame').addEventListener('click', openNewGameModal);
    document.getElementById('btn-open-usi').addEventListener('click', () => {
      document.getElementById('modal-usi').classList.add('open');
    });

    document.getElementById('btn-flip').addEventListener('click', () => {
      app.flipped = !app.flipped;
      BoardRenderer.renderBoard(el.canvasBoard, app.metrics, app.flipped);
      renderAll();
    });

    document.getElementById('btn-letter-mode').addEventListener('click', (e) => {
      app.letterMode = app.letterMode === 2 ? 1 : 2;
      e.target.textContent = app.letterMode === 2 ? '二字駒' : '一字駒';
      PieceAtlas.clearCache();
      renderAll();
    });

    function syncAudioModalUI() {
      const sfxOn = ShogiAudio.isEnabled();
      const voiceOn = ShogiVoice.isEnabled();
      const bgmTrack = ShogiBgm.getTrack();
      const bgmOn = bgmTrack !== 'off';

      const hdrBtn = document.getElementById('btn-sound');
      if (hdrBtn) {
        const anyOn = sfxOn || voiceOn || bgmOn;
        hdrBtn.textContent = anyOn ? '🔊音響' : '🔇消音';
        hdrBtn.classList.toggle('active', anyOn);
      }

      const btnSfx = document.getElementById('btn-toggle-sfx');
      if (btnSfx) {
        btnSfx.textContent = sfxOn ? 'ON' : 'OFF';
        btnSfx.classList.toggle('gold', sfxOn);
      }
      const sfxVolPct = Math.round(ShogiAudio.getVolume() * 100);
      const slSfx = document.getElementById('slider-sfx-vol');
      const valSfx = document.getElementById('val-sfx-vol');
      if (slSfx) slSfx.value = String(sfxVolPct);
      if (valSfx) valSfx.textContent = sfxVolPct + '%';

      const btnVoice = document.getElementById('btn-toggle-voice');
      if (btnVoice) {
        btnVoice.textContent = voiceOn ? 'ON' : 'OFF';
        btnVoice.classList.toggle('gold', voiceOn);
      }

      document.querySelectorAll('#bgm-track-grid .preset-chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.track === bgmTrack);
      });
      const bgmVolPct = Math.round(ShogiBgm.getVolume() * 100);
      const slBgm = document.getElementById('slider-bgm-vol');
      const valBgm = document.getElementById('val-bgm-vol');
      if (slBgm) slBgm.value = String(bgmVolPct);
      if (valBgm) valBgm.textContent = bgmVolPct + '%';
    }
    syncAudioModalUI();

    document.getElementById('btn-sound').addEventListener('click', () => {
      ShogiAudio.unlock();
      syncAudioModalUI();
      document.getElementById('modal-audio').classList.add('open');
    });

    document.getElementById('btn-toggle-sfx').addEventListener('click', () => {
      ShogiAudio.unlock();
      ShogiAudio.setEnabled(!ShogiAudio.isEnabled());
      syncAudioModalUI();
      if (ShogiAudio.isEnabled()) ShogiAudio.playMove({ pieceType: 'R', isCapture: false });
    });

    document.getElementById('btn-test-sfx').addEventListener('click', () => {
      ShogiAudio.unlock();
      if (!ShogiAudio.isEnabled()) ShogiAudio.setEnabled(true);
      syncAudioModalUI();
      ShogiAudio.playMove({ pieceType: 'R', col: 4, row: 4, isCapture: true });
    });

    document.getElementById('slider-sfx-vol').addEventListener('input', (e) => {
      ShogiAudio.setVolume(parseInt(e.target.value, 10) / 100);
      document.getElementById('val-sfx-vol').textContent = e.target.value + '%';
    });

    document.getElementById('btn-toggle-voice').addEventListener('click', () => {
      ShogiVoice.unlock();
      ShogiVoice.setEnabled(!ShogiVoice.isEnabled());
      syncAudioModalUI();
      if (ShogiVoice.isEnabled()) ShogiVoice.speak('よみあげ、オン');
    });

    document.getElementById('btn-test-voice').addEventListener('click', () => {
      ShogiVoice.unlock();
      if (!ShogiVoice.isEnabled()) ShogiVoice.setEnabled(true);
      syncAudioModalUI();
      ShogiVoice.speak('ななろく、ふ。おうて！');
    });

    document.getElementById('bgm-track-grid').addEventListener('click', (e) => {
      const chip = e.target.closest('.preset-chip');
      if (!chip) return;
      ShogiAudio.unlock();
      ShogiBgm.setTrack(chip.dataset.track);
      syncAudioModalUI();
      const label = ShogiBgm.TRACKS[chip.dataset.track] ? ShogiBgm.TRACKS[chip.dataset.track].name : chip.dataset.track;
      showToast(`BGM: ${label}`);
    });

    document.getElementById('slider-bgm-vol').addEventListener('input', (e) => {
      ShogiBgm.setVolume(parseInt(e.target.value, 10) / 100);
      document.getElementById('val-bgm-vol').textContent = e.target.value + '%';
    });

    document.getElementById('btn-viz').addEventListener('click', (e) => {
      app.vizEnabled = !app.vizEnabled;
      e.target.classList.toggle('active', app.vizEnabled);
      e.target.textContent = app.vizEnabled ? '矢印:ON' : '矢印:OFF';
      renderAll();
    });

    document.getElementById('btn-fx').addEventListener('click', (e) => {
      const order = ['full', 'subtle', 'off'];
      const labels = { full: '演出:雅', subtle: '演出:控', off: '演出:OFF' };
      const next = order[(order.indexOf(VfxCutin.getMode()) + 1) % 3];
      VfxCutin.setMode(next);
      e.target.textContent = labels[next];
      e.target.classList.toggle('active', next !== 'off');
    });

    document.getElementById('btn-aura-cycle').addEventListener('click', (e) => {
      const order = ['king', 'attacks', 'off'];
      const labels = { king: 'オーラ:玉', attacks: 'オーラ:利き', off: 'オーラ:OFF' };
      app.auraMode = order[(order.indexOf(app.auraMode) + 1) % 3];
      e.target.textContent = labels[app.auraMode];
      renderAll();
    });

    // Time preset chips inside New Game modal
    document.getElementById('time-preset-grid').addEventListener('click', (e) => {
      const chip = e.target.closest('.preset-chip');
      if (!chip) return;
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.toggle('active', c === chip));
      const pid = chip.dataset.preset;
      const side = document.getElementById('ng-side').value === 'w' ? 'w' : 'b';
      if (TIME_PRESETS[pid]) {
        applyTimeConfigToModal(TIME_PRESETS[pid].build(side));
      }
    });

    document.getElementById('tc-b-type').addEventListener('change', () => syncSideTimeInputVisibility('b'));
    document.getElementById('tc-w-type').addEventListener('change', () => syncSideTimeInputVisibility('w'));
    document.getElementById('ng-side').addEventListener('change', () => {
      const activeChip = document.querySelector('.preset-chip.active');
      if (activeChip && (activeChip.dataset.preset === 'human_free_ai5' || activeChip.dataset.preset === 'human_free_ai10')) {
        const side = document.getElementById('ng-side').value === 'w' ? 'w' : 'b';
        applyTimeConfigToModal(TIME_PRESETS[activeChip.dataset.preset].build(side));
      }
    });

    document.getElementById('btn-start-newgame').addEventListener('click', () => {
      document.getElementById('modal-newgame').classList.remove('open');
      ShogiAudio.unlock();
      startNewGame({
        mode: document.getElementById('ng-mode').value,
        humanSide: document.getElementById('ng-side').value,
        senteEngine: document.getElementById('ng-sente-engine').value,
        goteEngine: document.getElementById('ng-gote-engine').value,
        timeConfig: readTimeConfigFromModal(),
        sfen: document.getElementById('ng-sfen').value,
        announceStart: true
      });
    });

    const mBtnUndo = document.getElementById('m-btn-undo');
    if (mBtnUndo) mBtnUndo.addEventListener('click', () => document.getElementById('btn-undo').click());

    const mBtnHint = document.getElementById('m-btn-hint');
    if (mBtnHint) {
      mBtnHint.addEventListener('click', () => {
        if (app.aiThinking || app.analyzing || app.review.running) return;
        app.vizEnabled = true;
        document.getElementById('btn-viz').classList.add('active');
        document.getElementById('btn-viz').textContent = '矢印:ON';
        analyzeCurrentPositionOnce(1200);
        showToast('AIのおすすめ手を盤面の矢印で表示します...');
      });
    }

    const mBtnResign = document.getElementById('m-btn-resign');
    if (mBtnResign) {
      mBtnResign.addEventListener('click', () => {
        document.getElementById('btn-resign').click();
        mBtnResign.textContent = app.resignArmed ? '本当に投了？' : '投了';
        if (app.resignArmed) {
          setTimeout(() => { if (!app.resignArmed) mBtnResign.textContent = '投了'; }, 3100);
        }
      });
    }

    const mBtnKifu = document.getElementById('m-btn-kifu');
    if (mBtnKifu) {
      mBtnKifu.addEventListener('click', () => {
        openMobilePanel(app.gameOver ? 'review' : 'kifu');
      });
    }

    const btnMobileClose = document.getElementById('btn-mobile-close-panel');
    if (btnMobileClose) {
      btnMobileClose.addEventListener('click', () => closeMobilePanel());
    }

    // Human controls
    document.getElementById('btn-undo').addEventListener('click', () => {
      if (app.states.length <= 1) return;
      stopFullReview();
      stopAllEngines();
      cancelActiveAnim();
      hideGameOverBanner();
      const back = (app.mode === 'human_ai' && app.states.length >= 3 && currentState().turn === app.humanSide) ? 2 : 1;
      app.states = app.states.slice(0, app.states.length - back);
      app.moves = app.moves.slice(0, app.moves.length - back);
      app.evals = app.evals.slice(0, app.evals.length - back);
      app.viewPly = app.states.length - 1;
      app.gameOver = false;
      app.candidates = [];
      app.pvPreviewMoves = null;
      app.turnStartTs = Date.now();
      app.legalMovesCache = ShogiRules.generateLegalMoves(currentState());
      renderAll();
      showToast(`${back}手戻しました`);
      if (app.mode === 'human_ai' && currentState().turn !== app.humanSide) {
        setTimeout(() => triggerAiMove(), 200);
      }
    });

    document.getElementById('btn-hint').addEventListener('click', () => {
      if (app.aiThinking || app.analyzing || app.review.running) return;
      app.vizEnabled = true;
      document.getElementById('btn-viz').classList.add('active');
      document.getElementById('btn-viz').textContent = '矢印:ON';
      switchSideTab('review');
      analyzeCurrentPositionOnce(1200);
      showToast('AIがおすすめ候補手を調べています...');
    });

    document.getElementById('btn-resign').addEventListener('click', () => {
      if (app.gameOver) return;
      const jaLbl = document.getElementById('resign-ja');
      if (!app.resignArmed) {
        app.resignArmed = true;
        jaLbl.textContent = '本当に投了？';
        setTimeout(() => { app.resignArmed = false; jaLbl.textContent = '投了'; }, 3000);
        return;
      }
      app.resignArmed = false;
      jaLbl.textContent = '投了';
      stopAllEngines();
      app.gameOver = true;
      app.gameResultText = '投了により終局';
      el.gameStatePill.textContent = app.gameResultText;
      VfxCutin.showCutin('投了', '終局', false, 1100);
      ShogiAudio.playDefeat();
      ShogiVoice.speakEvent('resign');
      showGameOverBanner(app.gameResultText);
    });

    // Spectator controls
    document.getElementById('btn-ai-toggle').addEventListener('click', (e) => {
      if (app.gameOver) return;
      app.aiLoopRunning = !app.aiLoopRunning;
      e.target.textContent = app.aiLoopRunning ? '一時停止' : '観戦再開';
      if (app.aiLoopRunning && !app.aiThinking) triggerAiMove();
      else if (!app.aiLoopRunning) stopAllEngines();
    });

    document.getElementById('btn-ai-step').addEventListener('click', () => {
      app.aiLoopRunning = false;
      document.getElementById('btn-ai-toggle').textContent = '観戦再開';
      if (!app.gameOver && !app.aiThinking) triggerAiMove();
    });

    document.getElementById('ai-delay-slider').addEventListener('input', (e) => {
      app.aiDelayMs = parseInt(e.target.value, 10);
      document.getElementById('ai-delay-val').textContent = (app.aiDelayMs / 1000).toFixed(2) + 's';
    });

    document.getElementById('ai-think-slider').addEventListener('input', (e) => {
      app.aiThinkMs = parseInt(e.target.value, 10);
      document.getElementById('ai-think-val').textContent = (app.aiThinkMs / 1000).toFixed(1) + 's';
    });

    // Analysis & Branch controls
    document.getElementById('btn-analyze-toggle').addEventListener('click', () => {
      if (app.analyzing) stopAllEngines();
      else startInfiniteAnalysis();
    });
    document.getElementById('btn-branch-return').addEventListener('click', returnToMainBranch);
    document.getElementById('btn-branch-return-2').addEventListener('click', returnToMainBranch);

    // USI raw send & external register
    document.getElementById('btn-usi-send').addEventListener('click', () => {
      const inp = document.getElementById('usi-raw-input');
      if (inp.value.trim()) {
        EngineClient.send({ type: 'usi:raw', engineId: 'neon-shogi', command: inp.value.trim() });
        inp.value = '';
      }
    });

    document.getElementById('btn-register-ext').addEventListener('click', () => {
      const label = document.getElementById('ext-label').value.trim();
      const command = document.getElementById('ext-cmd').value.trim();
      const argsStr = document.getElementById('ext-args').value.trim();
      if (!command) { showToast('実行コマンドを入力してください'); return; }
      EngineClient.send({
        type: 'engine:register',
        label: label || command,
        command,
        args: argsStr ? argsStr.split(/\s+/) : []
      });
      showToast(`外部エンジン "${label || command}" を起動中...`);
    });

    // SFEN / KIF IO
    const copySfen = () => {
      const sfen = ShogiRules.toSfen(currentState());
      navigator.clipboard.writeText(sfen).then(() => showToast('SFENをコピーしました')).catch(() => showToast('コピーに失敗しました'));
    };
    const copyKif = () => {
      const kif = ShogiRules.exportKif(app.moves, app.startSfen);
      navigator.clipboard.writeText(kif).then(() => showToast('KIF棋譜をコピーしました')).catch(() => showToast('コピーに失敗しました'));
    };
    document.getElementById('btn-copy-sfen').addEventListener('click', copySfen);
    document.getElementById('btn-copy-kif').addEventListener('click', copyKif);
    document.getElementById('btn-modal-copy-sfen').addEventListener('click', copySfen);
    document.getElementById('btn-modal-copy-kif').addEventListener('click', copyKif);

    document.getElementById('btn-kifu-io').addEventListener('click', () => {
      const usiLine = (app.startSfen === ShogiRules.START_SFEN ? 'position startpos' : `position sfen ${app.startSfen}`)
        + (app.moves.length ? ' moves ' + app.moves.map((m) => m.usi).join(' ') : '');
      document.getElementById('kifu-io-text').value = usiLine;
      document.getElementById('modal-kifu').classList.add('open');
    });

    document.getElementById('btn-load-kifu-text').addEventListener('click', () => {
      const txt = document.getElementById('kifu-io-text').value.trim();
      if (!txt) return;
      stopFullReview();
      stopAllEngines();
      let sfen = ShogiRules.START_SFEN;
      let moveTokens = [];
      if (txt.startsWith('position ')) {
        const mIdx = txt.indexOf(' moves ');
        const head = mIdx >= 0 ? txt.slice(0, mIdx) : txt;
        if (head.startsWith('position sfen ')) sfen = head.slice(14).trim();
        if (mIdx >= 0) moveTokens = txt.slice(mIdx + 7).trim().split(/\s+/);
      } else {
        sfen = txt;
      }
      startNewGame({ mode: 'analysis', sfen });
      let cur = app.states[0];
      for (const tok of moveTokens) {
        const legal = ShogiRules.generateLegalMoves(cur);
        const match = legal.find((m) => m.usi === tok);
        if (!match) break;
        const next = ShogiRules.applyMoveUnchecked(cur, match);
        app.moves.push({ usi: tok, ja: ShogiRules.formatMoveJa(cur, match), timeSec: 0 });
        app.states.push(next);
        app.evals.push(0);
        cur = next;
      }
      app.viewPly = app.states.length - 1;
      app.legalMovesCache = ShogiRules.generateLegalMoves(cur);
      document.getElementById('modal-kifu').classList.remove('open');
      renderAll();
      showToast(`${app.moves.length}手読み込みました`);
    });

    // Transport bar
    document.getElementById('btn-nav-first').addEventListener('click', () => jumpToPly(0));
    document.getElementById('btn-nav-prev').addEventListener('click', () => jumpToPly(app.viewPly - 1));
    document.getElementById('btn-nav-next').addEventListener('click', () => jumpToPly(app.viewPly + 1));
    document.getElementById('btn-nav-last').addEventListener('click', () => jumpToPly(app.states.length - 1));
    document.getElementById('btn-nav-play').addEventListener('click', (e) => {
      if (app.replayTimer) {
        clearInterval(app.replayTimer);
        app.replayTimer = null;
        e.target.textContent = '▶';
      } else {
        e.target.textContent = '❚❚';
        app.replayTimer = setInterval(() => {
          if (app.viewPly >= app.states.length - 1) {
            clearInterval(app.replayTimer); app.replayTimer = null; e.target.textContent = '▶';
          } else {
            jumpToPly(app.viewPly + 1);
          }
        }, 700);
      }
    });

    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.remove('open'));
    });

    // Eval graph click/scrub
    EvalGraph.bindScrub(el.evalGraphCanvas, () => app.evals.length, (ply) => jumpToPly(ply));

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') jumpToPly(app.viewPly - 1);
      else if (e.key === 'ArrowRight') jumpToPly(app.viewPly + 1);
      else if (e.key === 'Home') jumpToPly(0);
      else if (e.key === 'End') jumpToPly(app.states.length - 1);
      else if (e.key === ' ') { e.preventDefault(); document.getElementById('btn-nav-play').click(); }
      else if (e.key === 'f' || e.key === 'F') document.getElementById('btn-flip').click();
      else if (e.key === 'a' || e.key === 'A') document.getElementById('btn-viz').click();
      else if (e.key === 'h' || e.key === 'H') document.getElementById('btn-hint').click();
      else if (e.key === 'Escape') {
        app.selectedSq = null; app.selectedHand = null; app.legalTargets = [];
        el.promoPopover.classList.add('hidden'); app.pendingPromo = null;
        renderAll();
      }
    });
  }

  // === Boot & PWA Service Worker Registration ===
  bindEvents();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Initialize game state & board layout FIRST so synchronous local PWA worker callbacks never see empty state!
  resizeAll();
  startNewGame({ mode: 'human_ai', humanSide: 'b', presetId: 'human_free_ai5' });

  EngineClient.connect(onServerMessage, (connected, mode) => {
    app.backendMode = mode || (connected ? 'native' : 'connecting');
    if (app.backendMode === 'native') {
      el.connBadge.textContent = 'PC最強AI接続済';
      el.connBadge.style.color = '#7CE8B9';
      EngineClient.send({ type: 'engine:init', engineId: 'neon-shogi' });
    } else if (app.backendMode === 'local_pwa') {
      el.connBadge.textContent = '端末内蔵AI (オフライン対応)';
      el.connBadge.style.color = 'var(--gold-bright)';
    } else {
      el.connBadge.textContent = '接続中...';
      el.connBadge.style.color = 'var(--shu-bright)';
    }
    renderPlayerCards();
  });
})();
