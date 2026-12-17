/* Guarda o app no aparelho para abrir rápido e funcionar sem internet */
const CACHE = 'juiz-truco-v3';
// Cabeçalhos que deixam o reconhecimento usar vários núcleos do processador
function coi(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
const CORE = ['./', 'index.html', 'style.css', 'app.js', 'worker.js', 'manifest.webmanifest',
  'vendor/ort.min.js', 'vendor/ort.min.mjs', 'tts-worker.js', 'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm',
  'model/cartas.onnx', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const path = new URL(e.request.url).pathname;
  const heavy = /\/(model|vendor|cards|icons)\//.test(path);
  const save = res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return res; };
  // arquivos grandes: do aparelho primeiro; tela e regras: da internet primeiro (para receber atualizações)
  const p = heavy
    ? caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(save))
    : fetch(e.request).then(save).catch(() => caches.match(e.request, { ignoreSearch: true }));
  e.respondWith(p.then(coi));
});
