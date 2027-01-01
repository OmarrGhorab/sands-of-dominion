import { InstancedMesh, MeshBasicNodeMaterial, PlaneGeometry, SRGBColorSpace, TextureLoader, type Camera, type Node, type Texture, Vector3 } from "three/webgpu";
import { color, float, floor, fract, instanceIndex, mix, positionLocal, texture, time, uniform, uv, vec2, vec3 } from "three/tsl";

export interface PlumeSheet { file: string; columns: number; rows: number; frames: number; fps: number }

/** Camera-facing smoke puffs that play a Bloodshot sprite sheet. Instances start at staggered frames. */
export async function createPlumes(sheet: PlumeSheet, count: number, tint: string): Promise<InstancedMesh> {
  const map: Texture = await new TextureLoader().loadAsync(`/sprites/${sheet.file}`);
  map.colorSpace = SRGBColorSpace;
  const frame = fract(time.mul(sheet.fps / sheet.frames).add(float(instanceIndex).div(count))).mul(sheet.frames);
  const sample = (index: Node<"float">) => {
    const cell = index.mod(sheet.frames);
    const at = vec2(cell.mod(sheet.columns), float(sheet.rows - 1).sub(floor(cell.div(sheet.columns))));
    return texture(map, uv().add(at).div(vec2(sheet.columns, sheet.rows)));
  };
  const texel = mix(sample(floor(frame)), sample(floor(frame).add(1)), fract(frame));
  const life = frame.div(sheet.frames);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  material.colorNode = texel.rgb.mul(color(tint));
  material.opacityNode = texel.a.mul(float(1).sub(life.pow(3)));
  const right = uniform(new Vector3());
  const up = vec3(0, 1, 0);
  material.positionNode = right.mul(positionLocal.x).add(up.mul(positionLocal.y.add(life.mul(1.5))));
  const mesh = new InstancedMesh(new PlaneGeometry(4, 4).translate(0, 2, 0), material, count);
  mesh.onBeforeRender = (_renderer, _scene, camera: Camera) => void right.value.setFromMatrixColumn(camera.matrixWorld, 0);
  return mesh;
}
