// Fully-local text embedder: ONNX inference through @huggingface/transformers
// (transformers.js, onnxruntime-node underneath). No HTTP embedding API, no API
// key. The only network use is the one-time download of the ONNX weights into the
// local model cache, and that happens on first use — never at plugin boot, and
// never on the memory write path.
//
// Loading is lazy: `@huggingface/transformers` is imported on the first `init()`,
// so a host without the package (or without the model cached) only loses vector
// ranking — search degrades to FTS and memory writes stay fast and offline.
// `engineFactory` is injectable so tests never touch the real native module.

import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync, readdirSync, statSync } from 'node:fs';

/** Default model: a small multilingual encoder that handles Russian and English. */
export const DEFAULT_EMBED_MODEL = 'Xenova/multilingual-e5-small';
/** Output dimension of the default model (BertModel, 384 hidden dims). */
export const DEFAULT_EMBED_DIMENSION = 384;

/** Default local cache for the ONNX weights, next to the other plugin state. */
export function defaultModelCacheDir(home = homedir()) {
  return join(home, '.dsh', 'dsh-assistants', 'models');
}

/**
 * Model families whose embedding is the CLS token rather than a mean over tokens.
 *
 * BGE (BAAI/bge-*) is trained that way: the model's own `1_Pooling/config.json`
 * declares `pooling_mode_cls_token: true` / `pooling_mode_mean_tokens: false`, and
 * the official README says to take the last hidden state of the first token plus L2
 * normalisation. transformers.js `feature-extraction` defaults to `mean`, so a BGE
 * model fed through it silently returns slightly-off vectors. A family enters this
 * table only once its pooling is confirmed against the model's own `1_Pooling`
 * config. `multilingual-e5-small` is a plain BERT, so it takes `mean`.
 */
const CLS_POOLED_MODEL_PATTERNS = [/bge/i];

/** Resolve pooling: explicit `cls`/`mean` wins, `auto` picks by model family. */
export function resolvePooling(pooling, model) {
  const mode = String(pooling ?? 'auto').trim().toLowerCase();
  if (mode === 'cls' || mode === 'mean') return mode;
  return CLS_POOLED_MODEL_PATTERNS.some((re) => re.test(String(model ?? ''))) ? 'cls' : 'mean';
}

/** Flatten a transformers.js Tensor [batch, dim] into Float32Array rows. */
function tensorToRows(tensor) {
  const { data, dims } = tensor;
  const rowLen = dims[dims.length - 1] || 0;
  const rows = [];
  for (let i = 0; i < data.length; i += rowLen) rows.push(data.slice(i, i + rowLen));
  if (rows.length === 0 && rowLen > 0) rows.push(data.slice(0, rowLen));
  return rows;
}

/**
 * Observe bytes flowing through transformers.js's `env.fetch` so a download can be
 * reported as "downloading NN%". This wraps the underlying fetch without changing
 * its success path; it only counts bytes on the way past. Small files (metadata)
 * are passed through untouched — progress over them would be noise.
 */
function installProgressFetch(env, currentHandler) {
  if (!env || env._dshProgressInstalled === true) return;
  const original = typeof env.fetch === 'function' ? env.fetch.bind(env) : globalThis.fetch;
  env.fetch = async (input, init) => {
    const response = await original(input, init);
    const handler = currentHandler();
    if (handler === null || handler === undefined || response === null || response.ok !== true || response.body === null) {
      return response;
    }
    const total = Number(response.headers?.get?.('content-length') ?? 0);
    if (total < 1024 * 1024) return response; // metadata, not model weights
    const url = typeof input === 'string' ? input : String(input?.url ?? '');
    const reader = response.body.getReader();
    let received = 0;
    const stream = new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        received += value.byteLength;
        handler({ received, total, url });
        controller.enqueue(value);
      },
      cancel(reason) {
        return reader.cancel(reason);
      }
    });
    return new Response(stream, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    });
  };
  env._dshProgressInstalled = true;
}

export class LocalEmbedder {
  constructor(opts = {}) {
    this.model = opts.model ?? DEFAULT_EMBED_MODEL;
    this.dimension = opts.dimension ?? DEFAULT_EMBED_DIMENSION;
    this.device = opts.device ?? 'cpu';
    this.dtype = opts.dtype ?? 'q8';
    this.batchSize = opts.batchSize ?? 8;
    this.cacheDir = String(opts.cacheDir ?? '').trim() || defaultModelCacheDir();
    this.poolingMode = String(opts.pooling ?? 'auto').trim().toLowerCase();
    this.pooling = resolvePooling(this.poolingMode, this.model);
    this.logger = opts.logger ?? null;
    // Test hook: replace the engine factory without touching the real module.
    this.engineFactory = opts.engineFactory ?? null;
    // Set by the download action while a run is in flight; cleared afterwards.
    this.onProgress = opts.onProgress ?? null;
    // A hung ONNX must not hang a search forever: the model load (which may be a
    // long download) gets a generous timeout, inference a short one.
    this.initTimeoutMs = opts.initTimeoutMs ?? 600000;
    this.embedTimeoutMs = opts.embedTimeoutMs ?? 15000;
    this.extractor = null;
    this.ready = false;
    this._loadError = null;
    this._loading = null;
  }

  /**
   * Load the model lazily. Idempotent: concurrent callers share one load. A failed
   * load is remembered so an offline host does not hammer the download on every
   * embed; an explicit download/reindex resets it via `reset()`.
   */
  async init() {
    if (this.extractor) return this;
    if (this._loadError) throw this._loadError;
    if (this._loading) return this._loading;
    this._loading = withTimeout(
      (async () => {
        try {
          const { env, pipeline } = await this.#engine();
          // Mirror cache_dir onto env.cacheDir: transformers.js's tokenizer pre-check
          // drops the caller's cache_dir, and without this it would hit the network
          // even when the model is fully cached (the known v4 behaviour).
          env.cacheDir = this.cacheDir;
          installProgressFetch(env, () => this.onProgress);
          this.extractor = await pipeline('feature-extraction', this.model, {
            dtype: this.dtype,
            device: this.device,
            cache_dir: this.cacheDir
          });
          this.ready = true;
          this.logger?.info?.(`[dsh-assistants] local embedder ready: ${this.model} (dim=${this.dimension}, pooling=${this.pooling})`);
          return this;
        } catch (error) {
          this._loadError = error;
          throw error;
        } finally {
          this._loading = null;
        }
      })(),
      this.initTimeoutMs,
      `embedder init (${this.model})`
    );
    return this._loading;
  }

  async #engine() {
    if (this.engineFactory !== null) return this.engineFactory();
    return import('@huggingface/transformers');
  }

  /** Embed many texts; each row is L2-normalised. Throws on failure. */
  async embed(texts) {
    if (!Array.isArray(texts)) throw new TypeError('embed expects an array of strings');
    await this.init();
    const out = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const chunk = texts.slice(i, i + this.batchSize);
      const tensor = await withTimeout(this.extractor(chunk, { pooling: this.pooling, normalize: true }), this.embedTimeoutMs, 'embedder embed');
      out.push(...tensorToRows(tensor));
    }
    if (out[0] && out[0].length > 0) this.dimension = out[0].length;
    return out;
  }

  /** Embed one text into a L2-normalised Float32Array. Throws on failure. */
  async embedSingle(text) {
    const rows = await this.embed([String(text)]);
    return rows[0];
  }

  /** Canonical identity of the vector space: model id plus the pooling mode. */
  get modelKey() {
    return this.pooling === 'mean' ? this.model : `${this.model}@${this.pooling}`;
  }

  /** Forget a failed load so an explicit download/reindex can retry. */
  reset() {
    this._loadError = null;
    this._loading = null;
  }

  dispose() {
    try {
      this.extractor?.dispose?.();
    } catch {
      // best-effort: some engines free resources on GC
    }
    this.extractor = null;
    this.ready = false;
    this._loadError = null;
    this._loading = null;
  }
}

/** Reject a promise after `ms` so a hung native call cannot block the caller. */
function withTimeout(promise, ms, label) {
  if (!(ms > 0)) return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Recursively collect every regular file under a directory (no symlink follow). */
function walkFiles(dir, onFile) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, onFile);
    else if (entry.isFile()) onFile(full, entry.name);
  }
}

/**
 * Report the model-cache state without importing transformers or touching the
 * embedder. `present` means the essential files exist anywhere under the cache dir
 * (`config.json`, a tokenizer, and at least one `.onnx` weights file); `size` is the
 * total byte count of everything cached. Any unreadable state answers `unknown`
 * rather than a false "not downloaded".
 */
export function modelCacheStatus(cacheDir, model) {
  const root = String(cacheDir ?? '').trim();
  if (root === '') return { cacheDir: root, model: String(model ?? ''), present: false, size: 0, files: 0, status: 'unknown' };
  if (!existsSync(root)) return { cacheDir: root, model: String(model ?? ''), present: false, size: 0, files: 0, status: 'not-downloaded' };
  let size = 0;
  let files = 0;
  let hasConfig = false;
  let hasTokenizer = false;
  let hasOnnx = false;
  try {
    walkFiles(root, (file, name) => {
      try {
        size += statSync(file).size;
      } catch {
        // a file that vanished mid-scan does not make the whole answer unknown
      }
      files += 1;
      const lower = name.toLowerCase();
      if (lower === 'config.json') hasConfig = true;
      if (lower === 'tokenizer.json' || lower === 'tokenizer_config.json') hasTokenizer = true;
      if (lower.endsWith('.onnx')) hasOnnx = true;
    });
  } catch {
    return { cacheDir: root, model: String(model ?? ''), present: false, size: 0, files: 0, status: 'unknown' };
  }
  if (files === 0) return { cacheDir: root, model: String(model ?? ''), present: false, size: 0, files: 0, status: 'not-downloaded' };
  const present = hasConfig && hasTokenizer && hasOnnx;
  return {
    cacheDir: root,
    model: String(model ?? ''),
    present,
    size,
    files,
    status: present ? 'ready' : 'partial'
  };
}
