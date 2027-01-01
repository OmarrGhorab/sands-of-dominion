import {
  CapsuleGeometry, Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial,
  OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene, WebGPURenderer,
} from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createPlumes, type PlumeSheet } from "./renderer/plumes";
import type { Snapshot } from "./simulation/worker";

/** Phase 0 integration scene: Blood movement, a Bloodshot model and a Bloodshot effect in one Three.js view. */
const TILE_UNITS = 1024;
const MAP = 128;

const renderer = new WebGPURenderer({ antialias: true });
await renderer.init();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
document.body.append(renderer.domElement);

const scene = new Scene();
scene.background = new Color("#D8B77B");
const camera = new OrthographicCamera();
camera.position.set(100, 100, 100);
camera.lookAt(0, 0, 0);
camera.near = 1;
camera.far = 400;

const sun = new DirectionalLight("#FFE3B0", 3);
sun.position.set(60, 80, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, far: 250 });
scene.add(sun, new HemisphereLight("#BBD4E8", "#C6A16A", 1.2));

const ground = new Mesh(new PlaneGeometry(MAP, MAP).rotateX(-Math.PI / 2), new MeshStandardNodeMaterial({ color: "#D8B77B", roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);

const tower = (await new GLTFLoader().loadAsync("/models/round_tower.glb")).scene;
tower.traverse((node) => { if (node instanceof Mesh) node.castShadow = node.receiveShadow = true; });
tower.scale.setScalar(2);
scene.add(tower);

const sheets = (await (await fetch("/sprites/plumes.json")).json()) as Record<"smoke" | "dust" | "fire", PlumeSheet>;
const smoke = await createPlumes(sheets.smoke, 4, "#8C7F70");
smoke.position.y = 12;
smoke.scale.setScalar(2);
smoke.frustumCulled = false;
scene.add(smoke);

const units = new InstancedMesh(new CapsuleGeometry(0.22, 0.5, 3, 8).translate(0, 0.47, 0), new MeshStandardNodeMaterial({ color: "#9F3030", roughness: 0.8 }), 3000);
units.castShadow = true;
units.frustumCulled = false;
scene.add(units);

let previous: Snapshot | undefined;
let current: Snapshot | undefined;
let receivedAt = 0;
const worker = new Worker(new URL("./simulation/worker.ts", import.meta.url), { type: "module" });
worker.onmessage = ({ data }: MessageEvent<Snapshot>) => {
  previous = current;
  current = data;
  receivedAt = performance.now();
};

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  const height = 32;
  const width = (height * innerWidth) / innerHeight;
  Object.assign(camera, { left: -width, right: width, top: height, bottom: -height });
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

const matrix = new Matrix4();
renderer.setAnimationLoop(() => {
  if (current && previous) {
    const blend = Math.min(1, (performance.now() - receivedAt) / 50);
    for (let i = 0; i < units.count; i++) {
      const at = (axis: number) => {
        const from = previous!.positions[i * 2 + axis]!;
        return (from + (current!.positions[i * 2 + axis]! - from) * blend) / TILE_UNITS - MAP / 2;
      };
      units.setMatrixAt(i, matrix.makeTranslation(at(0), 0, at(1)));
    }
    units.instanceMatrix.needsUpdate = true;
  }
  renderer.render(scene, camera);
  document.body.dataset.tick = String(current?.tick ?? 0);
  document.body.dataset.frame = String(renderer.info.frame);
});
document.body.dataset.backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl2";
