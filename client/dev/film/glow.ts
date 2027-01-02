import { PointLight, type Scene } from "three/webgpu";
import { FIRELIGHT, type Flames } from "../../src/renderer/flames";

interface Source { x: number; y: number; z: number; power: number; seed: number }

/** Lets fire light what stands around it. A match has too many flames for that; a shot has a few that matter. */
export class Glow {
  private readonly lamps: PointLight[] = [];
  private sources: Source[] = [];

  constructor(scene: Scene, count: number, flames: Flames) {
    for (let i = 0; i < count; i++) {
      const lamp = new PointLight("#fff", 0, 46, 2);
      lamp.color.setRGB(FIRELIGHT[0], FIRELIGHT[1] * 1.15, FIRELIGHT[2] * 1.5);
      scene.add(lamp);
      this.lamps.push(lamp);
    }
    if (!count) return;
    const push = flames.push.bind(flames);
    flames.push = (x, y, z, way, size, seed) => { push(x, y, z, way, size, seed); this.add(x, y + size * 0.4, z, size * size * 3.4, seed); };
  }

  add(x: number, y: number, z: number, power: number, seed: number): void {
    const near = this.sources.find((one) => Math.hypot(one.x - x, one.y - y, one.z - z) < 2);
    if (near) near.power = Math.min(Math.max(near.power, 26), near.power + power * 0.4);
    else this.sources.push({ x, y, z, power, seed });
  }

  /** Gives the lamps to the fires that light the most of what is around `over`. */
  update(time: number, over: { x: number; z: number }): void {
    const worth = ({ x, z, power }: Source): number => power / (60 + (x - over.x) ** 2 + (z - over.z) ** 2);
    const best = this.sources.sort((a, b) => worth(b) - worth(a)).slice(0, this.lamps.length);
    this.lamps.forEach((lamp, i) => {
      const source = best[i];
      lamp.intensity = 0;
      if (!source) return;
      const t = time + source.seed * 40;
      lamp.position.set(source.x + Math.sin(t * 7) * 0.05, source.y, source.z + Math.cos(t * 9) * 0.05);
      lamp.intensity = source.power * (1 + Math.sin(t * 11) * 0.1 + Math.sin(t * 23 + 1) * 0.07 + Math.sin(t * 5.3 + 2) * 0.1);
    });
    this.sources = [];
  }
}
