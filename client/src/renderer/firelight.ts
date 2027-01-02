import { CustomBlending, DoubleSide, MeshBasicNodeMaterial, OneFactor, OneMinusDstColorFactor, OrthographicCamera, Scene, type Node, type WebGPURenderer } from "three/webgpu";
import { attribute, smoothstep, varying, vec3, vec4 } from "three/tsl";
import { LIGHT_MAP, type Atmosphere } from "./atmosphere";
import { Quads } from "./quads";
import type { Rig } from "./rig";
import { hash } from "./scale";

/** Where fires light the land tonight, seen from above. Drawn anew in every frame of a night, and read by every lit material. */
export class Firelight {
  private readonly scene = new Scene();
  /** Nothing is projected: the spots know their place in the picture. */
  private readonly camera = new OrthographicCamera();
  private readonly spots: Quads;

  constructor(private readonly air: Atmosphere, private readonly rig: Rig) {
    const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, transparent: true, side: DoubleSide });
    // Two fires are brighter than one, and a hundred no brighter than daylight.
    Object.assign(material, { blending: CustomBlending, blendSrc: OneMinusDstColorFactor, blendDst: OneFactor });
    const spot = attribute<"vec4">("quad0", "vec4") as unknown as Node<"vec4">;
    const corner = attribute<"vec3">("position", "vec3").xy as unknown as Node<"vec2">;
    const at = spot.xy.add(corner.mul(spot.z)).sub(air.firesAt.xy).mul(air.firesAt.z).mul(2).sub(1);
    material.vertexNode = vec4(at.x, at.y.negate(), 0, 1);
    const near = smoothstep(1, 0, (varying(corner) as unknown as Node<"vec2">).length()).pow(1.25);
    material.fragmentNode = vec4(vec3(near.mul(varying(spot.w) as unknown as Node<"float">)), 1);
    this.spots = new Quads(this.scene, material, 0);
  }

  begin(): void {
    this.spots.begin();
    const half = this.rig.reach * 1.1 + 8;
    const texel = (half * 2) / LIGHT_MAP;
    const snap = (value: number) => Math.round(value / texel) * texel;
    this.air.firesAt.value.set(snap(this.rig.center.x) - half, snap(this.rig.center.z) - half, 1 / (half * 2));
  }

  /** Light within `radius` metres of a fire, which is never quite still, unless the player asked for less motion. */
  push(x: number, z: number, radius: number, strength: number, seed: number): void {
    const time = this.rig.reducedMotion ? 0 : this.air.time.value;
    const flicker = 1 + 0.07 * Math.sin(time * 9 + seed * 40) + 0.05 * Math.sin(time * 23 + seed * 90);
    this.spots.push(x + 0.12 * Math.sin(time * 7 + seed * 60), z + 0.12 * Math.cos(time * 8 + seed * 50), radius * flicker, strength * flicker, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  }

  /** Torch or brazier number `id` with the light it gives in this hour. */
  at(x: number, z: number, radius: number, id: number): void {
    this.push(x, z, radius, this.air.night.value, hash(id, 3));
  }

  render(renderer: WebGPURenderer): void {
    this.spots.end();
    renderer.setRenderTarget(this.air.fires);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }

  dispose(): void {
    this.spots.dispose();
  }
}
