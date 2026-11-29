/**
 * A local embedder: transformers.js (onnxruntime-node underneath) running a small sentence-embedding model in-process.
 * Models download once into prototypes/memory/.cache/models (the app would put them beside its voice models).
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

export const CACHE = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'models');
env.cacheDir = CACHE;
/** EMBED_DEVICE=wasm runs onnxruntime-web's WebAssembly build instead of the native onnxruntime-node (which has no Intel Mac binary) */
const DEVICE = process.env.EMBED_DEVICE as 'wasm' | 'cpu' | undefined;

export interface EmbedModel {
  id: string;
  dtype: 'q8' | 'fp32' | 'q4' | 'fp16';
  dims: number;
  /** what goes in front of a search text and a stored fact (e5 models want both) */
  query?: string;
  passage?: string;
  note: string;
}

export const MODELS: Record<string, EmbedModel> = {
  minilm: { id: 'Xenova/all-MiniLM-L6-v2', dtype: 'q8', dims: 384, note: 'English, the smallest common choice' },
  bge: { id: 'Xenova/bge-small-en-v1.5', dtype: 'q8', dims: 384, query: 'Represent this sentence for searching relevant passages: ', note: 'English, stronger retrieval' },
  e5: { id: 'Xenova/multilingual-e5-small', dtype: 'q8', dims: 384, query: 'query: ', passage: 'passage: ', note: '100 languages (Hindi included)' },
};

export class Embedder {
  private pipe?: FeatureExtractionPipeline;
  constructor(readonly model: EmbedModel) {}

  async load(): Promise<void> {
    this.pipe ??= (await pipeline('feature-extraction', this.model.id, { dtype: this.model.dtype, ...(DEVICE ? { device: DEVICE } : {}) })) as FeatureExtractionPipeline;
  }

  private async run(texts: string[]): Promise<Float32Array[]> {
    await this.load();
    const out = await this.pipe!(texts, { pooling: 'mean', normalize: true });
    const flat = out.data as Float32Array;
    const d = this.model.dims;
    return texts.map((_, i) => flat.slice(i * d, (i + 1) * d));
  }

  query(text: string): Promise<Float32Array> { return this.run([(this.model.query ?? '') + text]).then((v) => v[0]!); }
  passages(texts: string[]): Promise<Float32Array[]> { return this.run(texts.map((t) => (this.model.passage ?? '') + t)); }
}

/** both sides normalised: the dot product is the cosine */
export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}
