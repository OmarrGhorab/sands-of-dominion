import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { flatten, type Model, type ModelInfo } from "./model";
import { standIn } from "./standins";

/** Hands out a model at once and announces the real one when its file has arrived. */
export class ModelLibrary {
  private readonly models = new Map<string, Model>();
  private readonly listeners = new Map<string, Set<(model: Model) => void>>();
  private readonly loader = new GLTFLoader();
  private catalogue: Record<string, ModelInfo> = {};
  private disposed = false;
  private pending = 0;

  async open(): Promise<void> {
    try {
      const response = await fetch("/models/models.json");
      if (response.ok) this.catalogue = (await response.json()) as Record<string, ModelInfo>;
    } catch {
      // No catalogue: every model stays a stand-in.
    }
  }

  get loading(): boolean {
    return this.pending > 0;
  }

  has(key: string): boolean {
    return key in this.catalogue;
  }

  get(key: string): Model {
    let model = this.models.get(key);
    if (!model) {
      model = standIn(key);
      this.models.set(key, model);
      if (this.has(key)) void this.load(key);
    }
    return model;
  }

  /** Calls back whenever a better model for the key arrives. Returns the unsubscribe function. */
  onChange(key: string, listener: (model: Model) => void): () => void {
    const set = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, set);
    set.add(listener);
    return () => set.delete(listener);
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  private async load(key: string): Promise<void> {
    this.pending++;
    try {
      const { scene } = await this.loader.loadAsync(`/models/${key}.glb`);
      if (this.disposed) return;
      const model = flatten(scene, this.catalogue[key]!);
      this.models.set(key, model);
      for (const listener of this.listeners.get(key) ?? []) listener(model);
    } catch (error) {
      console.warn(`Model ${key} did not load, its stand-in stays`, error);
    } finally {
      this.pending--;
    }
  }
}
