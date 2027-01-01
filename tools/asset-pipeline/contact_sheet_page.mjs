// Runs in the browser. Draws models at the game's isometric angle with stand-in materials, for judging shapes.
import * as THREE from "three";
import { GLTFLoader } from "/three/examples/jsm/loaders/GLTFLoader.js";

const base = {
  stone: 0xd6b27a, stone_dark: 0xa88457, plaster: 0xe6d1a6, wood: 0xa87d4c, wood_dark: 0x72502f, thatch: 0xc9a457, tile: 0xc06a44,
  metal: 0x8d9199, brass: 0xd9aa49, cloth: 0xf2ead8, team: 0x9f3030, skin: 0xb07a50, leather: 0x80522f, foliage: 0x5d8a42,
  trunk: 0x9a754a, wheat: 0xd9b348, water: 0x398c9a, glow: 0xffb347, dirt: 0xb3925f, hide: 0xb58352,
};
const SIZE = 512;
/** Draws a repeating 2 m texture and uses it as both tone and relief. */
function texture(draw) {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }), c = canvas.getContext("2d");
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = "#e8e8e8"; c.fillRect(0, 0, SIZE, SIZE);
  draw(c, rand);
  for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "60,40,20"},0.07)`; c.fillRect(rand() * SIZE, rand() * SIZE, 1 + rand() * 5, 1 + rand() * 5); }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.5, 0.5); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const masonry = texture((c, rand) => {
  c.fillStyle = "#a9a29a"; c.fillRect(0, 0, SIZE, SIZE);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 2; i++) {
    const w = SIZE / 2, h = SIZE / 4, x = i * w + (row % 2) * w * 0.5, g = 205 + rand() * 50;
    for (const dx of [0, -SIZE]) { c.fillStyle = `rgb(${g},${g - 3},${g - 9})`; c.fillRect(x + dx + 4, row * h + 4, w - 8, h - 8); }
  }
});
const grain = texture((c, rand) => { for (let i = 0; i < 220; i++) { c.fillStyle = `rgba(40,20,5,${rand() * 0.22})`; c.fillRect(rand() * SIZE, 0, 1 + rand() * 5, SIZE); } });
const straw = texture((c, rand) => { for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(70,40,5,${rand() * 0.3})`; c.fillRect(rand() * SIZE, rand() * SIZE, 2, 20 + rand() * 60); } });
const rough = texture((c, rand) => { for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(90,60,20,${rand() * 0.06})`; c.beginPath(); c.arc(rand() * SIZE, rand() * SIZE, 20 + rand() * 60, 0, 7); c.fill(); } });
const pantiles = texture((c, rand) => {
  for (let i = 0; i < 10; i++) { const x = i * SIZE / 10, g = c.createLinearGradient(x, 0, x + SIZE / 10, 0); g.addColorStop(0, "#a0a0a0"); g.addColorStop(0.5, "#fff"); g.addColorStop(1, "#a0a0a0"); c.fillStyle = g; c.fillRect(x, 0, SIZE / 10 + 1, SIZE); }
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(120,50,20,${rand() * 0.2})`; c.fillRect(Math.floor(rand() * 10) * SIZE / 10, rand() * SIZE, SIZE / 10, 60); }
});
const maps = { tile: pantiles, stone: masonry, stone_dark: masonry, wood: grain, wood_dark: grain, trunk: grain, thatch: straw, wheat: straw, plaster: rough, dirt: rough };
const materials = Object.fromEntries(Object.entries(base).map(([name, color]) => [name, new THREE.MeshStandardMaterial({
  color, vertexColors: true, map: maps[name] ?? null, bumpMap: maps[name] ?? null, bumpScale: 3,
  roughness: name === "metal" || name === "brass" ? 0.45 : name === "water" ? 0.15 : 0.9, metalness: name === "metal" || name === "brass" ? 0.5 : 0,
  emissive: name === "glow" ? 0xff7a18 : 0, side: name === "foliage" ? THREE.DoubleSide : THREE.FrontSide,
})]));

const loader = new GLTFLoader(), cache = new Map();
async function load(key) {
  if (!cache.has(key)) cache.set(key, loader.loadAsync(`/models/${key}.glb`).then(({ scene }) => {
    scene.traverse((o) => { if (o.isMesh) { o.material = materials[o.material.name]; o.castShadow = o.receiveShadow = true; } });
    return scene;
  }));
  return (await cache.get(key)).clone();
}
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("canvas"), antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setScissorTest(true);

/** cells: [{ label, items: [{ key, x, z, turn, y }], span }]. Angles are in degrees. */
window.draw = async ({ cells, columns, cell, angle = 45, pitch = 35 }) => {
  const rows = Math.ceil(cells.length / columns);
  renderer.setSize(columns * cell[0], rows * cell[1]);
  for (const [i, { label, items, span }] of cells.entries()) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdcb981);
    const group = new THREE.Group();
    for (const { key, x = 0, z = 0, y = 0, turn = 0, count, step } of items) {
      for (let n = 0; n < (count ?? 1); n++) {
        const model = await load(key);
        model.position.set(x + (step?.[0] ?? 0) * n, y, z + (step?.[1] ?? 0) * n);
        model.rotation.y = (turn * Math.PI) / 180;
        group.add(model);
      }
    }
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group), ball = box.getBoundingSphere(new THREE.Sphere());
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xd8b77b, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.005; ground.receiveShadow = true;
    scene.add(ground, new THREE.HemisphereLight(0xcfe0f5, 0xb98a4e, 1.5));
    const sun = new THREE.DirectionalLight(0xffe2b0, 4.2), r = ball.radius * 1.3;
    sun.position.copy(ball.center).add(new THREE.Vector3(-0.35, 1.0, 0.75).multiplyScalar(r * 3));
    sun.target.position.copy(ball.center);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.02 * Math.max(1, r / 8); sun.shadow.bias = -0.0005;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 6 });
    scene.add(sun, sun.target);
    const a = (angle * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    const camera = new THREE.OrthographicCamera();
    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p));
    camera.position.copy(ball.center).addScaledVector(dir, 300); camera.lookAt(ball.center); camera.far = 1000; camera.updateMatrixWorld();
    // Fit the projected bounds, so flat models fill their cell too.
    const view = new THREE.Box3();
    for (let c = 0; c < 8; c++) view.expandByPoint(new THREE.Vector3(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse));
    const mid = view.getCenter(new THREE.Vector3()), extent = view.getSize(new THREE.Vector3());
    const aspect = cell[0] / cell[1], h = span ?? Math.max(extent.y, extent.x / aspect) * 1.08;
    Object.assign(camera, { left: mid.x - (h * aspect) / 2, right: mid.x + (h * aspect) / 2, top: mid.y + h / 2, bottom: mid.y - h / 2 });
    camera.updateProjectionMatrix();
    const left = (i % columns) * cell[0], top = Math.floor(i / columns) * cell[1], bottom = (rows - 1) * cell[1] - top;
    renderer.setViewport(left, bottom, ...cell); renderer.setScissor(left, bottom, ...cell);
    renderer.render(scene, camera);
    const name = Object.assign(document.createElement("div"), { textContent: label });
    name.style.cssText = `left:${left + 6}px;top:${top + 4}px`;
    document.getElementById("labels").append(name);
    sun.shadow.map?.dispose();
  }
};
