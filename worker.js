/* Juiz de truco: roda o modelo de reconhecimento fora da tela principal */
importScripts('vendor/ort.min.js');

const SIZE = 640;
const ANCHORS = 8400;
const CLASSES = 49;
let session = null;

ort.env.wasm.wasmPaths = new URL('vendor/', self.location.href).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

function iou(a, b) {
  const x1 = Math.max(a.x1, b.x1), y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2), y2 = Math.min(a.y2, b.y2);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const u = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return u > 0 ? inter / u : 0;
}

function post(o, thr) {
  const cand = [];
  for (let i = 0; i < ANCHORS; i++) {
    let best = 0, cls = -1;
    for (let c = 0; c < CLASSES; c++) {
      const s = o[(4 + c) * ANCHORS + i];
      if (s > best) { best = s; cls = c; }
    }
    if (best < thr) continue;
    const cx = o[i], cy = o[ANCHORS + i], w = o[2 * ANCHORS + i], h = o[3 * ANCHORS + i];
    cand.push({ cls, score: best, x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 });
  }
  cand.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const d of cand) {
    if (keep.every(k => iou(k, d) < 0.45)) keep.push(d);
    if (keep.length >= 20) break;
  }
  return keep;
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      session = await ort.InferenceSession.create(new Uint8Array(m.model), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      // aquecimento: a primeira execução é sempre mais lenta
      const t = performance.now();
      await session.run({ images: new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE).fill(0.45), [1, 3, SIZE, SIZE]) });
      self.postMessage({ type: 'ready', warmMs: performance.now() - t, threads: ort.env.wasm.numThreads });
    } else if (m.type === 'run') {
      if (!session) throw new Error('modelo não carregado');
      const t = performance.now();
      const out = await session.run({ images: new ort.Tensor('float32', m.data, [1, 3, SIZE, SIZE]) });
      const o = out[session.outputNames[0]].data;
      self.postMessage({ type: 'result', id: m.id, dets: post(o, m.thr), ms: performance.now() - t });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String(err && err.message || err) });
  }
};
