'use strict';

/**
 * Hybrid Engine Client for 幽玄将棋 — NeonShogi.
 * - Automatically connects to the local PC Node.js/.NET 10 Native Engine over WebSocket when available.
 * - Seamlessly falls back to the built-in original JS Shogi AI Web Worker (localAiWorker.js)
 *   when opened as a standalone smartphone PWA, static site (GitHub Pages / Cloudflare Pages), or offline!
 */
window.EngineClient = (function () {
  let ws = null;
  let worker = null;
  let mode = 'connecting'; // 'native' | 'local_pwa' | 'connecting'
  let listeners = [];
  let statusCb = null;
  let queue = [];
  let fallbackTimer = null;

  function emit(msg) {
    for (const fn of listeners) fn(msg);
  }

  function setMode(newMode) {
    mode = newMode;
    if (statusCb) statusCb(newMode === 'native' || newMode === 'local_pwa', newMode);
  }

  function initLocalWorker() {
    if (worker) return;
    try {
      worker = new Worker('js/ai/localAiWorker.js');
      worker.onmessage = (ev) => {
        if (ev.data) emit(ev.data);
      };
      worker.onerror = (err) => {
        emit({ type: 'engine:error', engineId: 'neon-shogi', message: err.message || 'Local AI error' });
      };
    } catch (err) {
      emit({ type: 'engine:error', engineId: 'neon-shogi', message: 'Web Worker を起動できませんでした' });
      return;
    }

    setMode('local_pwa');
    emit({
      type: 'engines:list',
      engines: [
        { id: 'neon-shogi', label: 'NeonShogi Lite (端末内蔵AI)', name: 'NeonShogi Lite', author: 'Original JS Engine', ready: true, running: true, options: [] },
        { id: 'neon-shogi-2', label: 'NeonShogi Lite 2 (観戦用)', name: 'NeonShogi Lite 2', author: 'Original JS Engine', ready: true, running: true, options: [] }
      ]
    });

    while (queue.length > 0) {
      dispatchToWorker(queue.shift());
    }
  }

  function dispatchToWorker(obj) {
    if (!worker) return;
    if (obj.type === 'engine:go' || obj.type === 'engine:stop' || obj.type === 'engine:newgame') {
      worker.postMessage(obj);
    } else if (obj.type === 'engines:list') {
      emit({
        type: 'engines:list',
        engines: [
          { id: 'neon-shogi', label: 'NeonShogi Lite (端末内蔵AI)', name: 'NeonShogi Lite', author: 'Original JS Engine', ready: true, running: true, options: [] },
          { id: 'neon-shogi-2', label: 'NeonShogi Lite 2 (観戦用)', name: 'NeonShogi Lite 2', author: 'Original JS Engine', ready: true, running: true, options: [] }
        ]
      });
    }
  }

  function shouldTryNativeSocket() {
    if (location.protocol === 'file:') return false;
    // Try WebSocket if served from localhost / 127.0.0.1 / private LAN IP or custom port
    const h = location.hostname;
    const isLocal = h === 'localhost' || h === '127.0.0.1' || /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
    return isLocal;
  }

  function connect(onMessage, onStatus) {
    if (onMessage) listeners.push(onMessage);
    if (onStatus) statusCb = onStatus;

    if (!shouldTryNativeSocket()) {
      initLocalWorker();
      return;
    }

    // Try local native .NET 10 WebSocket first, with rapid fallback to built-in offline AI!
    fallbackTimer = setTimeout(() => {
      if (mode !== 'native') {
        initLocalWorker();
      }
    }, 1200);

    openSocket();
  }

  function openSocket() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}`;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      initLocalWorker();
      return;
    }

    ws.onopen = () => {
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      setMode('native');
      while (queue.length > 0 && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(queue.shift()));
      }
      send({ type: 'engines:list' });
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      emit(msg);
    };

    ws.onclose = () => {
      if (mode === 'native') {
        // Server went away -> switch seamlessly to built-in offline AI!
        initLocalWorker();
      } else if (!worker) {
        initLocalWorker();
      }
    };

    ws.onerror = () => {
      try { ws.close(); } catch (_) {}
    };
  }

  function send(obj) {
    if (mode === 'native' && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    } else if (mode === 'local_pwa' && worker) {
      dispatchToWorker(obj);
    } else {
      queue.push(obj);
    }
  }

  return { connect, send };
})();
