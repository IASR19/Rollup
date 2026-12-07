// Minimal service worker: only enables "add to home screen".
// The app depends on the internet — no offline writes, and API calls are never cached.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {
  // Network only (default browser behavior).
});
