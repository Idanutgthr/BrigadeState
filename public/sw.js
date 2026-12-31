// Minimal pass-through Service Worker to enable Android PWA "Add to Home Screen".
// Intentionally does NOT cache API responses or encrypted chat data.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Always let the browser handle network requests directly
});
