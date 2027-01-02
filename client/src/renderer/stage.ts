import type { MeshStandardNodeMaterial, Scene } from "three/webgpu";
import type { Detail } from "../game/quality";
import type { Atmosphere } from "./atmosphere";
import { Batch } from "./batch";
import type { Firelight } from "./firelight";
import type { Flames } from "./flames";
import type { Ground } from "./ground";
import type { ModelLibrary } from "./library";
import { createSurface } from "./materials";
import type { Model } from "./model";
import type { Rig } from "./rig";

/** What every drawing layer needs. */
export interface Stage {
  readonly scene: Scene;
  readonly air: Atmosphere;
  readonly ground: Ground;
  readonly rig: Rig;
  readonly library: ModelLibrary;
  readonly flames: Flames;
  readonly firelight: Firelight;
  readonly unitSurface: MeshStandardNodeMaterial;
  readonly stillSurface: MeshStandardNodeMaterial;
  readonly ghostSurface: MeshStandardNodeMaterial;
  readonly settings: Settings;
}

export interface Settings extends Detail {
  reducedMotion: boolean;
  colorblind: boolean;
}

export const createSurfaces = (air: Atmosphere) => ({
  unitSurface: createSurface(air, "unit"),
  stillSurface: createSurface(air, "still"),
  ghostSurface: createSurface(air, "ghost"),
});

/** Batches by model key, made on first use and refilled together. */
export class Batches {
  private readonly all = new Map<string, Batch>();
  private readonly offs: (() => void)[] = [];

  constructor(private readonly stage: Stage, private readonly material: MeshStandardNodeMaterial, private readonly castShadow = true, private readonly order = 0, private readonly reshape: (model: Model) => Model = (model) => model) {}

  /** `fixed` supplies a model that is not in the library. */
  get(key: string, fixed?: () => Model): Batch {
    let batch = this.all.get(key);
    if (!batch) {
      const made = new Batch(this.stage.scene, fixed ? fixed() : this.reshape(this.stage.library.get(key)), this.material, { castShadow: this.castShadow, order: this.order });
      if (!fixed) this.offs.push(this.stage.library.onChange(key, (model) => made.setModel(this.reshape(model))));
      this.all.set(key, made);
      batch = made;
    }
    return batch;
  }

  begin(): void {
    for (const batch of this.all.values()) batch.begin();
  }

  end(): void {
    for (const batch of this.all.values()) batch.end();
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const batch of this.all.values()) batch.dispose();
    this.all.clear();
  }
}
