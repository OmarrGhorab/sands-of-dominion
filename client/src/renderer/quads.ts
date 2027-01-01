import {
  DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, PlaneGeometry, type Material, type Scene,
} from "three/webgpu";

const STRIDE = 16;

/** Flat shapes drawn from four vectors each: marks on the ground, bars over heads, streaks in the air. */
export class Quads {
  private readonly mesh: Mesh<InstancedBufferGeometry>;
  private data = new Float32Array(64 * STRIDE);
  private buffer!: InstancedInterleavedBuffer;
  private count = 0;

  constructor(private readonly scene: Scene, material: Material, order: number) {
    const plane = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(plane.index);
    geometry.setAttribute("position", plane.getAttribute("position"));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    this.attach();
    scene.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  push(...values: number[]): void {
    if ((this.count + 1) * STRIDE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
      this.mesh.geometry.dispose();
      this.attach();
    }
    this.data.set(values, this.count++ * STRIDE);
  }

  end(): void {
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.instanceCount = this.count;
    if (this.count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * STRIDE);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as Material).dispose();
  }

  private attach(): void {
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    for (let i = 0; i < 4; i++) this.mesh.geometry.setAttribute(`quad${i}`, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
  }
}
