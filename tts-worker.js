/* Voz natural em português do Brasil (Piper, voz "faber"), gerada no próprio aparelho.
   A voz é baixada uma vez (cerca de 63 MB) e fica guardada no aparelho. */
import * as ort from './vendor/ort.min.mjs';
import { createPiperPhonemize } from './vendor/piper/piper_phonemize_glue.js';

const VOICE = 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx';
const CACHE = 'juiz-voz-v1';
const base = new URL('./', self.location.href).href;

ort.env.wasm.wasmPaths = base + 'vendor/';
ort.env.wasm.numThreads = 1;

let session = null, cfg = null;

async function cachedBytes(url, onProgress) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch (e) { /* sem cache */ }
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error('download falhou (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || 0;
  const reader = res.body.getReader(); const parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); got += value.length;
    if (onProgress) onProgress(got, total);
  }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  try { if (cache) await cache.put(url, new Response(buf)); } catch (e) { /* ok */ }
  return buf;
}

function phonemize(text) {
  return new Promise((ok, fail) => {
    let done = false;
    createPiperPhonemize({
      print: line => { if (done) return; try { const ids = JSON.parse(line).phoneme_ids; done = true; ok(ids); } catch (e) { /* outra saída */ } },
      printErr: () => {},
      locateFile: f => base + 'vendor/piper/' + (f.endsWith('.wasm') ? 'piper_phonemize.wasm' : f.endsWith('.data') ? 'piper_phonemize.data' : f),
    }).then(mod => {
      mod.callMain(['-l', cfg.espeak.voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
      setTimeout(() => { if (!done) fail(new Error('fonemas não gerados')); }, 8000);
    }).catch(fail);
  });
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      cfg = JSON.parse(new TextDecoder().decode(await cachedBytes(VOICE + '.json')));
      const model = await cachedBytes(VOICE, (got, total) => self.postMessage({ type: 'progress', got, total }));
      session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      await phonemize('olá'); // aquece o fonemizador
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'speak') {
      if (!session) throw new Error('voz não carregada');
      const ids = await phonemize(m.text);
      const inf = cfg.inference || {};
      const feeds = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, (inf.length_scale ?? 1) * (m.slow || 1), inf.noise_w ?? 0.8]), [3]),
      };
      if (cfg.speaker_id_map && Object.keys(cfg.speaker_id_map).length) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
      const out = await session.run(feeds);
      const audio = out.output.data;
      self.postMessage({ type: 'audio', id: m.id, audio, rate: cfg.audio.sample_rate }, [audio.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String(err && err.message || err) });
  }
};
