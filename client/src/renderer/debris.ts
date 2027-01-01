import { instance } from "./batch";
import type { Site } from "./buildings";
import { hash, TILE } from "./scale";
import { Batches, type Stage } from "./stage";

const GRAVITY = 13;
const LIMIT = 500;

interface Chunk { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; spin: number; size: number; age: number; life: number; wood: boolean }

/** Loose pieces that bounce and come to rest. Only for show: the simulation knows nothing of them. */
export class Debris {
  private chunks: Chunk[] = [];
  private readonly batches: Batches;

  constructor(private readonly stage: Stage) {
    this.batches = new Batches(stage, stage.stillSurface);
  }

  throw(x: number, y: number, z: number, speed: number, size: number, wood: boolean): void {
    if (this.chunks.length >= LIMIT) this.chunks.shift();
    const turn = Math.random() * Math.PI * 2;
    const out = speed * (0.3 + Math.random() * 0.7);
    this.chunks.push({ x, y, z, vx: Math.cos(turn) * out, vy: speed * (0.5 + Math.random()), vz: Math.sin(turn) * out, turn, spin: (Math.random() - 0.5) * 14, size: size * (0.5 + Math.random()), age: 0, life: 7 + Math.random() * 5, wood });
  }

  update(seconds: number): void {
    if (this.chunks.length === 0 && this.idle) return;
    this.idle = this.chunks.length === 0;
    this.batches.begin();
    for (const c of this.chunks) {
      c.age += seconds;
      const floor = this.stage.ground.heightAt(c.x, c.z);
      if (c.y > floor || c.vy > 0) {
        c.vy -= GRAVITY * seconds;
        c.x += c.vx * seconds; c.y += c.vy * seconds; c.z += c.vz * seconds;
        c.turn += c.spin * seconds;
        if (c.y <= floor) {
          c.y = floor;
          if (Math.abs(c.vy) > 1.5) { c.vy *= -0.32; c.vx *= 0.55; c.vz *= 0.55; c.spin *= 0.5; } else c.vy = 0;
        }
      }
      const fade = Math.min(1, c.life - c.age);
      this.batches.get(c.wood ? "debris_wood" : "rock_a", undefined).push(instance({ x: c.x, y: c.y - (1 - Math.max(0, fade)) * 0.4, z: c.z, yaw: c.turn, pitch: c.turn * 0.7, sx: c.size, sy: c.size, sz: c.size * (c.wood ? 2.4 : 1), seed: hash(c.life * 1000) }));
    }
    this.chunks = this.chunks.filter((c) => c.age < c.life);
    this.batches.end();
  }

  dispose(): void {
    this.batches.dispose();
  }

  private idle = true;
}

export function debrisOf(debris: Debris, site: Site, height: number, share: number): void {
  const count = Math.ceil((8 + site.w * site.h * 5) * share);
  for (let i = 0; i < count; i++) {
    debris.throw(site.cx + (Math.random() - 0.5) * site.w * TILE, site.cy + Math.random() * height, site.cz + (Math.random() - 0.5) * site.h * TILE, 3.5, 0.55, i % 4 === 0);
  }
}
