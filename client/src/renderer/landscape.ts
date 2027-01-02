import {
  BufferGeometry, DataTexture, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, MeshStandardNodeMaterial,
  NearestFilter, MirroredRepeatWrapping, RGBAFormat, RGFormat, UnsignedByteType, type Node, type Scene, BufferAttribute,
} from "three/webgpu";
import {
  attribute, abs, clamp as clampNode, dot, float, Fn, fract, fwidth, int, ivec2, max, min, mix, normalize, positionWorld, pow, sin, smoothstep,
  texture, textureLoad, uniform, varyingProperty, vec2, vec3, vec4, color as paint,
} from "three/tsl";
import { Terrain } from "../generated/interface";
import { toViewNormal, type Atmosphere } from "./atmosphere";
import { Layer } from "./detail";
import { NO_WATER, SUBDIVISIONS, type Ground } from "./ground";
import { clamp, TILE } from "./scale";

const CHUNK = 16;
/** Chunks past the map's border, where the land goes on as its own mirror image: more than a player's screen can reach. */
const BORDER = 4;

type F = Node<"float">;
type V2 = Node<"vec2">;
type V3 = Node<"vec3">;
type V4 = Node<"vec4">;

/** The ground and the water: two draws for all visible chunks, shaped in the vertex shader from one height texture. */
export class Landscape {
  private readonly surfaceMap: DataTexture;
  private readonly splatA: DataTexture;
  private readonly splatB: DataTexture;
  private readonly overlayMap: DataTexture;
  private readonly overlayAmount = uniform(0);
  private readonly gridAmount = uniform(0);
  private readonly land: Mesh<InstancedBufferGeometry>;
  private readonly water: Mesh<InstancedBufferGeometry>;
  private readonly wet: Uint8Array;
  private readonly occupied: Uint8Array;
  private readonly chunks: number;

  constructor(private readonly scene: Scene, private readonly ground: Ground, private readonly air: Atmosphere) {
    const { size, side } = ground;
    this.chunks = Math.ceil(size / CHUNK);
    this.wet = new Uint8Array(this.chunks * this.chunks);
    this.occupied = new Uint8Array(size * size);
    this.surfaceMap = new DataTexture(ground.surface, side, side, RGFormat, FloatType);
    this.surfaceMap.minFilter = this.surfaceMap.magFilter = NearestFilter;
    const map = () => {
      const made = new DataTexture(new Uint8Array(size * size * 4), size, size, RGBAFormat, UnsignedByteType);
      made.minFilter = made.magFilter = LinearFilter;
      made.wrapS = made.wrapT = MirroredRepeatWrapping;
      made.needsUpdate = true;
      return made;
    };
    this.splatA = map();
    this.splatB = map();
    this.overlayMap = map();

    const grid = chunkGrid();
    const capacity = (this.chunks + BORDER * 2) ** 2;
    const mesh = (material: MeshStandardNodeMaterial): Mesh<InstancedBufferGeometry> => {
      const geometry = new InstancedBufferGeometry();
      geometry.setIndex(grid.index);
      geometry.setAttribute("position", grid.getAttribute("position"));
      geometry.setAttribute("chunk", new InstancedBufferAttribute(new Float32Array(capacity * 2), 2));
      const made = new Mesh(geometry, material);
      made.frustumCulled = false;
      made.matrixAutoUpdate = false;
      made.receiveShadow = true;
      scene.add(made);
      return made;
    };
    this.land = mesh(this.landMaterial());
    this.land.castShadow = true;
    this.water = mesh(this.waterMaterial());
    this.water.renderOrder = 1;
  }

  /** Repaints changed tiles. */
  apply(tiles: readonly number[], surface: boolean): void {
    if (tiles.length === 0) return;
    const { size } = this.ground;
    if (surface) {
      this.surfaceMap.needsUpdate = true;
      this.wet.fill(0);
      for (let tile = 0; tile < size * size; tile++) {
        const terrain = this.ground.terrain[tile]!;
        if (terrain < Terrain.shallow || terrain > Terrain.deep) continue;
        const x = tile % size;
        const y = (tile / size) | 0;
        for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) {
          this.wet[clamp((y + dy) / CHUNK | 0, 0, this.chunks - 1) * this.chunks + clamp((x + dx) / CHUNK | 0, 0, this.chunks - 1)] = 1;
        }
      }
    }
    const a = this.splatA.image.data as Uint8Array;
    const b = this.splatB.image.data as Uint8Array;
    for (const tile of tiles) {
      const terrain = this.ground.terrain[tile]!;
      const x = tile % size;
      const y = (tile / size) | 0;
      a[tile * 4] = terrain === Terrain.dune ? 255 : 0;
      a[tile * 4 + 1] = terrain === Terrain.grass ? 255 : 0;
      a[tile * 4 + 2] = terrain === Terrain.fertile ? 255 : 0;
      a[tile * 4 + 3] = terrain === Terrain.rock || terrain === Terrain.cliff ? 255 : 0;
      b[tile * 4] = terrain === Terrain.road ? 255 : 0;
      let damp = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (this.ground.isWater(x + dx, y + dy)) damp++;
      b[tile * 4 + 1] = Math.min(255, damp * 22);
    }
    this.splatA.needsUpdate = this.splatB.needsUpdate = true;
  }

  /** Darkens the ground around buildings, as daylight does where walls block the sky. */
  setOccupied(tiles: Iterable<number>): void {
    const { size } = this.ground;
    this.occupied.fill(0);
    for (const tile of tiles) this.occupied[tile] = 1;
    const b = this.splatB.image.data as Uint8Array;
    let changed = false;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += this.occupied[this.ground.tileAt(x + dx, y + dy)]! * (dx && dy ? 1 : dx || dy ? 2 : 4);
      const value = sum * 15;
      const at = (y * size + x) * 4 + 2;
      if (b[at] !== value) { b[at] = value; changed = true; }
    }
    if (changed) this.splatB.needsUpdate = true;
  }

  /** `color` gives red, green, blue and strength from 0 to 255 for a tile; undefined turns the overlay off. */
  setOverlay(color: ((tile: number) => readonly [number, number, number, number]) | undefined): void {
    this.overlayAmount.value = color ? 0.62 : 0;
    if (!color) return;
    const data = this.overlayMap.image.data as Uint8Array;
    for (let tile = 0; tile < this.ground.size ** 2; tile++) data.set(color(tile), tile * 4);
    this.overlayMap.needsUpdate = true;
  }

  setGrid(shown: boolean): void {
    this.gridAmount.value = shown ? 1 : 0;
  }

  owns(object: unknown): boolean {
    return object === this.land || object === this.water;
  }

  /** Chooses the chunks to draw. */
  cull(visible: (x: number, z: number, radius: number) => boolean): void {
    const land = this.land.geometry.getAttribute("chunk") as InstancedBufferAttribute;
    const water = this.water.geometry.getAttribute("chunk") as InstancedBufferAttribute;
    let lands = 0;
    let waters = 0;
    const metres = CHUNK * TILE;
    for (let y = -BORDER; y < this.chunks + BORDER; y++) for (let x = -BORDER; x < this.chunks + BORDER; x++) {
      if (!visible((x + 0.5) * metres, (y + 0.5) * metres, metres * 0.75 + 4)) continue;
      land.setXY(lands++, x, y);
      if (this.wet[mirrored(y, this.chunks) * this.chunks + mirrored(x, this.chunks)]) water.setXY(waters++, x, y);
    }
    land.needsUpdate = water.needsUpdate = true;
    this.land.geometry.instanceCount = lands;
    this.water.geometry.instanceCount = waters;
    this.land.visible = lands > 0;
    this.water.visible = waters > 0;
  }

  dispose(): void {
    for (const mesh of [this.land, this.water]) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as MeshStandardNodeMaterial).dispose();
    }
    for (const map of [this.surfaceMap, this.splatA, this.splatB, this.overlayMap]) map.dispose();
  }

  /** Grid point of the vertex, and a reader of the surface around it. */
  private vertex(): { grid: V2; read: (dx: number, dy: number) => V2 } {
    const grid = attribute<"vec2">("chunk", "vec2").mul(CHUNK * SUBDIVISIONS).add(attribute<"vec3">("position", "vec3").xz) as unknown as V2;
    const last = this.ground.side - 1;
    const read = (dx: number, dy: number) => {
      const at = abs(float(last).sub(abs(float(last).sub(abs(grid.add(vec2(dx, dy)))))));
      return textureLoad(this.surfaceMap, ivec2(int(at.x.add(0.5)), int(at.y.add(0.5)))).rg as unknown as V2;
    };
    return { grid, read };
  }

  /** 1 on the map and around it, falling to 0 where the last chunks end. */
  private inside(): F {
    const end = BORDER * CHUNK * TILE;
    return smoothstep(end, end * 0.7, this.air.past()) as unknown as F;
  }

  private landMaterial(): MeshStandardNodeMaterial {
    const { air } = this;
    const material = new MeshStandardNodeMaterial({ metalness: 0 });
    const normalSlot = varyingProperty("vec3", "vNormal");
    material.positionNode = Fn(() => {
      const { grid, read } = this.vertex();
      const step = (2 * TILE) / SUBDIVISIONS;
      normalSlot.assign(normalize(vec3(read(-1, 0).x.sub(read(1, 0).x), step, read(0, -1).x.sub(read(0, 1).x))));
      return vec3(grid.x.mul(TILE / SUBDIVISIONS), read(0, 0).x, grid.y.mul(TILE / SUBDIVISIONS));
    })();

    const p = positionWorld.xz as unknown as V2;
    const facing = normalize(normalSlot) as unknown as V3;
    const broad = air.layer(p.mul(0.011) as unknown as V2, Layer.cloud);
    const middle = air.layer(p.mul(0.07) as unknown as V2, Layer.cloud);
    const warp = middle.rg.sub(0.5).mul(4.6).add(air.layer(p.mul(0.31) as unknown as V2, Layer.cloud).rg.sub(0.5).mul(1.3));
    const at = p.add(warp).div(this.ground.size * TILE);
    const a = texture(this.splatA, at).toVar() as unknown as V4;
    const b = texture(this.splatB, at).toVar() as unknown as V4;
    const contact = texture(this.splatB, p.div(this.ground.size * TILE)).b as unknown as F;

    const sand = air.layer(p.mul(0.13) as unknown as V2, Layer.sand).toVar() as unknown as V4;
    const dune = air.layer(vec2(p.x.mul(0.05).add(p.y.mul(0.02)), p.y.mul(0.05).sub(p.x.mul(0.02))) as unknown as V2, Layer.dune) as unknown as V4;
    const grass = air.layer(p.mul(0.19) as unknown as V2, Layer.grass).toVar() as unknown as V4;
    const soil = air.layer(p.mul(0.17) as unknown as V2, Layer.soil) as unknown as V4;
    const road = air.layer(p.mul(0.16) as unknown as V2, Layer.road).toVar() as unknown as V4;
    const steep = smoothstep(0.86, 0.66, facing.y) as unknown as F;
    const wall = abs(facing.x).greaterThan(abs(facing.z)).select(positionWorld.zy, positionWorld.xy);
    const rock = air.layer(mix(p, wall, steep.greaterThan(0.5).select(1, 0)).mul(0.11) as unknown as V2, Layer.rock).toVar() as unknown as V4;

    /** Lets the finer texture decide where two grounds meet, so the border is ragged instead of blurred. */
    const edge = (weight: F, relief: F, contrast = 0.5): F => smoothstep(0.32, 0.62, weight.add(relief.sub(0.5).mul(contrast))) as unknown as F;
    const isDune = edge(a.r, broad.g as unknown as F) as F;
    const isGrass = edge(a.g, grass.x as unknown as F, 0.7).mul(air.lushness) as unknown as F;
    const isFertile = edge(a.b, soil.x as unknown as F, 0.6);
    const isRoad = edge(b.r.mul(1.15) as unknown as F, road.x as unknown as F, 0.9);
    const isRock = max(edge(a.a, rock.x as unknown as F, 0.9), steep) as unknown as F;
    const damp = smoothstep(0.1, 0.75, b.g.add(middle.b.sub(0.5).mul(0.4))) as unknown as F;

    material.colorNode = Fn(() => {
      const light = (sample: V4) => sample.x.mul(2);
      const color = vec3(mix(paint("#CB9352"), paint("#EBBF7E"), smoothstep(0.3, 0.68, broad.r)).mul(light(sand))).toVar();
      color.mulAssign(mix(vec3(1.05, 0.98, 0.9), vec3(0.97, 1, 1.06), middle.g));
      // Stony, slightly darker flats break up the open sand.
      const stony = smoothstep(0.53, 0.64, broad.g.mul(0.7).add(middle.b.mul(0.3)));
      color.assign(mix(color, mix(paint("#B98A55"), paint("#D0A56C"), middle.r).mul(light(road)), stony.mul(0.55)));
      color.assign(mix(color, mix(paint("#DDAE66"), paint("#EBC485"), broad.g).mul(light(dune)), isDune));
      const turf = mix(paint("#5F7A33"), paint("#A59A4C"), smoothstep(0.3, 0.75, broad.g.mul(0.5).add(middle.r.mul(0.5)))).mul(light(grass));
      // Green never covers the desert completely: dry patches show through.
      const thin = smoothstep(0.78, 0.55, middle.r.mul(0.6).add(grass.y.mul(0.4)));
      color.assign(mix(color, turf, isGrass.mul(thin.mul(0.45).add(0.55))));
      const bank = smoothstep(0.1, 0.55, damp.add(middle.r.sub(0.5).mul(0.9))).mul(air.lushness);
      color.assign(mix(color, mix(paint("#6E8438"), paint("#8D8D44"), middle.g).mul(light(grass)), bank.mul(0.8).mul(isDune.oneMinus())));
      const field = mix(paint("#7D6138"), paint("#6F7D36"), smoothstep(0.42, 0.66, grass.x.mul(0.5).add(middle.r.mul(0.5))).mul(air.lushness));
      color.assign(mix(color, field.mul(light(soil)), isFertile.mul(0.94)));
      color.assign(mix(color, mix(paint("#8A6A45"), paint("#A5845A"), middle.r).mul(light(road)), isRoad.mul(0.94)));
      const stone = mix(paint("#C79F66"), paint("#E3C492"), rock.y).mul(light(rock));
      color.assign(mix(color, stone, isRock));
      color.mulAssign(mix(vec3(1), vec3(0.62, 0.55, 0.45), contact.mul(contact).mul(0.9)));
      color.mulAssign(mix(vec3(1), vec3(0.6, 0.56, 0.5), air.wetness.mul(0.8)));
      const overlay = texture(this.overlayMap, p.div(this.ground.size * TILE));
      color.assign(mix(color, overlay.rgb.mul(overlay.rgb), overlay.a.mul(this.overlayAmount).mul(air.aloft.oneMinus())));
      const tile = p.div(TILE);
      const line = abs(fract(tile.sub(0.5)).sub(0.5)).div(fwidth(tile));
      color.assign(mix(color, color.mul(0.8), smoothstep(1.1, 0.2, min(line.x, line.y)).mul(this.gridAmount).mul(air.aloft.oneMinus())));
      return vec4(color.mul(this.inside().mul(0.97).add(0.03)), 1);
    })();

    const bump = (sample: V4, strength: number) => sample.zw.sub(0.5).mul(2 * strength);
    const relief = mix(mix(mix(mix(mix(bump(sand, 0.55), bump(dune, 0.7), isDune), bump(grass, 0.8), isGrass), bump(soil, 1), isFertile), bump(road, 0.8), isRoad), bump(rock, 1), isRock);
    const normal = mix(vec3(relief.x, 0, relief.y), abs(facing.x).greaterThan(abs(facing.z)).select(vec3(0, relief.y, relief.x), vec3(relief.x, relief.y, 0)), steep);
    material.normalNode = toViewNormal(normalize(facing.add(normal)) as unknown as V3);
    material.roughnessNode = mix(float(0.97), 0.6, air.wetness);
    material.aoNode = contact.mul(0.55).oneMinus();
    material.outputNode = air.finish();
    return material;
  }

  private waterMaterial(): MeshStandardNodeMaterial {
    const { air } = this;
    const material = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false });
    const depthSlot = varyingProperty("float", "vDepth");
    material.positionNode = Fn(() => {
      const { grid, read } = this.vertex();
      const here = read(0, 0).toVar();
      const dry = here.y.lessThan(NO_WATER / 2);
      depthSlot.assign(dry.select(float(-1), here.y.sub(here.x)));
      return vec3(grid.x.mul(TILE / SUBDIVISIONS), dry.select(here.x.sub(0.5), here.y), grid.y.mul(TILE / SUBDIVISIONS));
    })();

    const p = positionWorld.xz as unknown as V2;
    const t = air.time;
    const depth = depthSlot as unknown as F;
    const one = air.layer(p.mul(0.085).add(vec2(t.mul(0.011), t.mul(0.019))) as unknown as V2, Layer.water).toVar() as unknown as V4;
    const two = air.layer(vec2(p.y.mul(0.17).sub(t.mul(0.016)), p.x.mul(0.17).add(t.mul(0.013))) as unknown as V2, Layer.water).toVar() as unknown as V4;
    const broad = air.layer(p.mul(0.017).add(t.mul(0.002)) as unknown as V2, Layer.cloud) as unknown as V4;
    const ripple = one.zw.sub(0.5).add(two.wz.sub(0.5));
    material.normalNode = toViewNormal(normalize(vec3(ripple.x.mul(0.5), 1, ripple.y.mul(0.5))) as unknown as V3);

    const shore = depth.add(two.z.sub(0.5).mul(0.16));
    // Two lines of foam that lap against the bank, broken up by the ripple pattern.
    const lap = sin(t.mul(0.9).add(broad.r.mul(22))).mul(0.045);
    const line = smoothstep(0.17, 0.05, shore.add(lap)).add(smoothstep(0.05, 0, abs(shore.sub(0.3).add(lap.mul(1.6)))).mul(0.45));
    const foam = clampNode(line.mul(smoothstep(0.2, 0.62, one.x.add(two.x).mul(0.6).add(0.22))), 0, 1);
    const shallow = paint("#5CC9AE");
    const middle = paint("#1C9AA0");
    const deep = paint("#0D6676");
    const body = mix(mix(shallow, middle, smoothstep(0.15, 1, depth.add(broad.g.sub(0.5).mul(0.5)))), deep, smoothstep(0.9, 2.7, depth.add(broad.r.sub(0.5))));
    const crest = one.x.mul(two.x).mul(0.5).add(one.x.mul(0.1));
    const tinted = body.mul(crest.mul(0.9).add(0.86)).add(vec3(0.05, 0.13, 0.11).mul(crest));
    material.colorNode = vec4(mix(tinted, vec3(0.93, 0.9, 0.8), foam.mul(0.85)).mul(this.inside()), 1);
    material.opacityNode = smoothstep(0, 0.05, shore).mul(mix(0.6, 0.96, smoothstep(0.1, 1.2, depth)).add(foam));
    material.roughnessNode = mix(0.16, 0.9, foam);
    const spark = pow(max(0, dot(normalize(vec3(ripple.x, 0.5, ripple.y)), normalize(vec3(-0.5, 0.75, 0.42)))), 60);
    // Water scatters the sky from every side, so that a shadow on it is never as dark as one on land.
    const scattered = tinted.mul(0.22).mul(this.inside());
    material.emissiveNode = scattered.add(vec3(1, 0.86, 0.6).mul(spark).mul(0.55).mul(smoothstep(0.1, 0.5, depth)));
    material.outputNode = air.finish();
    return material;
  }
}

/** The chunk, or its mirror image for one past the border. */
const mirrored = (at: number, count: number): number => clamp(at < 0 ? -1 - at : at >= count ? 2 * count - 1 - at : at, 0, count - 1);

function chunkGrid(): BufferGeometry {
  const n = CHUNK * SUBDIVISIONS;
  const positions = new Float32Array((n + 1) ** 2 * 3);
  const indices: number[] = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    const at = y * (n + 1) + x;
    positions.set([x, 0, y], at * 3);
    if (x < n && y < n) indices.push(at, at + n + 1, at + 1, at + 1, at + n + 1, at + n + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}
