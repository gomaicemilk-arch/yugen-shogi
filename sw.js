'use strict';

/**
 * Offline-First PWA Service Worker for 幽玄将棋 — NeonShogi.
 * Caches all UI assets + built-in original JS Shogi AI Worker so smartphone users
 * can play & run post-game AI reviews completely offline (e.g. while traveling!).
 */
const CACHE_NAME = 'neonshogi-yugen-v6';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './css/tokens.css?v=6',
  './css/layout.css?v=6',
  './css/components.css?v=6',
  './js/shogiRules.js?v=6',
  './js/audio/shogiAudio.js?v=6',
  './js/audio/shogiVoice.js?v=6',
  './js/audio/shogiBgm.js?v=6',
  './js/renderer/boardCanvas.js?v=6',
  './js/renderer/pieceAtlas.js?v=6',
  './js/renderer/aiOverlay.js?v=6',
  './js/renderer/vfxCutin.js?v=6',
  './js/ui/evalGraph.js?v=6',
  './js/net/engineClient.js?v=6',
  './js/ai/localAiWorker.js',
  './js/main.js?v=6'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return;

  // Network-first when online (so local PC edits appear immediately), instant cache fallback when offline!
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
