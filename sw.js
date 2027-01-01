'use strict';

/**
 * Offline-First PWA Service Worker for 幽玄将棋 — NeonShogi.
 * Caches all UI assets + built-in original JS Shogi AI Worker so smartphone users
 * can play & run post-game AI reviews completely offline (e.g. while traveling!).
 */
const CACHE_NAME = 'neonshogi-yugen-v4';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './js/shogiRules.js',
  './js/audio/shogiAudio.js',
  './js/audio/shogiVoice.js',
  './js/audio/shogiBgm.js',
  './js/renderer/boardCanvas.js',
  './js/renderer/pieceAtlas.js',
  './js/renderer/aiOverlay.js',
  './js/renderer/vfxCutin.js',
  './js/ui/evalGraph.js',
  './js/net/engineClient.js',
  './js/ai/localAiWorker.js',
  './js/main.js'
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
