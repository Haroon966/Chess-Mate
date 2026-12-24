/* scan-worker.js - module worker of "Scan a board": runs the model (ONNX Runtime Web, one thread) away from the page.
   in : { type:'load', files: { js, wasm, model } (Blobs) }            -> { type:'loaded' }
        { type:'read', w, h, rgba: ArrayBuffer }                       -> { type:'read', logits, direction, pic:{mean,sharp}, ms }
   out on failure: { type:'error', at:'load'|'read', kind:'memory'|'other', text } */
import './scan-core.js';
const C = self.ScanCore;
let ort = null, session = null;

const kind = (e) => (e instanceof RangeError || /memory|alloc|bad_alloc|out of bounds|abort/i.test(String((e && e.message) || e)) ? 'memory' : 'other');

async function load(d) {
  const js = URL.createObjectURL(new Blob([d.files.js], { type: 'text/javascript' })); // from the downloaded copy, so that it also starts offline
  try { ort = await import(js); } finally { URL.revokeObjectURL(js); }
  ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers that threads need
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';
  ort.env.wasm.wasmBinary = await d.files.wasm.arrayBuffer();
  const bytes = new Uint8Array(await d.files.model.arrayBuffer());
  session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], enableCpuMemArena: false, enableMemPattern: false });
  ort.env.wasm.wasmBinary = undefined;
}

async function read(d) {
  const size = C.MODEL.size, t = performance.now();
  const planes = C.resize(new Uint8ClampedArray(d.rgba), d.w, d.h, size), pic = C.light(planes, size);
  const input = new ort.Tensor('float32', C.normalise(planes), [1, 3, size, size]);
  const out = await session.run({ image: input });
  const logits = Float32Array.from(out.logits.data), direction = out.direction ? Array.from(out.direction.data) : null;
  input.dispose(); for (const k of Object.keys(out)) out[k].dispose();
  return { type: 'read', logits, direction, pic, ms: Math.round(performance.now() - t) };
}

self.onmessage = async (e) => {
  const d = e.data;
  try {
    if (d.type === 'load') { await load(d); self.postMessage({ type: 'loaded' }); }
    else if (d.type === 'read') self.postMessage(await read(d));
  } catch (err) { self.postMessage({ type: 'error', at: d.type, kind: kind(err), text: String((err && err.message) || err).slice(0, 300) }); }
};
