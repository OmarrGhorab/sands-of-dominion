// Reads and writes the small subset of GLB the model pipeline uses: untextured indexed meshes, one primitive each.
export function readGlb(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const bin = bytes.subarray(28 + jsonLength);
  const accessor = (index) => {
    const a = json.accessors[index], view = json.bufferViews[a.bufferView];
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    const read = { 5121: "readUInt8", 5123: "readUInt16LE", 5125: "readUInt32LE", 5126: "readFloatLE" }[a.componentType];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? width * size;
    const out = new Array(a.count * width);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < width; c++) out[i * width + c] = bin[read](start + i * stride + c * size);
    return out;
  };
  return json.nodes.map((node) => {
    const primitive = json.meshes[node.mesh].primitives[0];
    return {
      name: node.name,
      origin: node.matrix ? node.matrix.slice(12, 15) : [0, 0, 0],
      get indices() { return accessor(primitive.indices); },
      attribute: (name) => accessor(primitive.attributes[name]),
    };
  });
}

/** Writes nodes as one interleaved buffer: position, normal, metric UV, and the 8-bit tint (COLOR_0). */
export function writeGlb(nodes) {
  const stride = 36, chunks = [], json = {
    asset: { version: "2.0", generator: "bloodshot, packed by tools/asset-pipeline" },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [],
  };
  let offset = 0;
  const view = (buffer, extra) => {
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, ...extra });
    const padded = Buffer.concat([buffer, Buffer.alloc(-buffer.length & 3)]);
    chunks.push(padded);
    offset += padded.length;
    return json.bufferViews.length - 1;
  };
  const accessor = (a) => json.accessors.push(a) - 1;
  for (const node of nodes) {
    const position = node.attribute("POSITION"), normal = node.attribute("NORMAL"), uv = node.attribute("TEXCOORD_0"), color = node.attribute("COLOR_0");
    const count = position.length / 3, colorWidth = color.length / count, vertices = Buffer.alloc(count * stride);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) {
        vertices.writeFloatLE(position[i * 3 + c], i * stride + c * 4);
        vertices.writeFloatLE(normal[i * 3 + c], i * stride + 12 + c * 4);
        vertices.writeUInt8(Math.round(color[i * colorWidth + c] * 255), i * stride + 32 + c);
        const stored = Math.fround(position[i * 3 + c]);
        min[c] = Math.min(min[c], stored);
        max[c] = Math.max(max[c], stored);
      }
      vertices.writeFloatLE(uv[i * 2], i * stride + 24);
      vertices.writeFloatLE(1 - uv[i * 2 + 1], i * stride + 28); // Undo Bloodshot's flip: V is height in metres.
      vertices.writeUInt8(255, i * stride + 35);
    }
    const triangles = node.indices;
    if (count > 65535) throw new Error(`${node.name}: too many vertices`);
    const indices = Buffer.alloc(triangles.length * 2);
    triangles.forEach((value, i) => indices.writeUInt16LE(value, i * 2));
    const shared = { bufferView: view(vertices, { byteStride: stride, target: 34962 }), count };
    const attributes = {
      POSITION: accessor({ ...shared, componentType: 5126, type: "VEC3", min, max }),
      NORMAL: accessor({ ...shared, byteOffset: 12, componentType: 5126, type: "VEC3" }),
      TEXCOORD_0: accessor({ ...shared, byteOffset: 24, componentType: 5126, type: "VEC2" }),
      COLOR_0: accessor({ ...shared, byteOffset: 32, componentType: 5121, normalized: true, type: "VEC4" }),
    };
    const index = accessor({ bufferView: view(indices, { target: 34963 }), count: triangles.length, componentType: 5123, type: "SCALAR" });
    const name = node.name.split(":").at(-1);
    let material = json.materials.findIndex((m) => m.name === name);
    if (material < 0) material = json.materials.push({ name, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 } }) - 1;
    json.meshes.push({ name: node.name, primitives: [{ attributes, indices: index, material }] });
    json.nodes.push({ name: node.name, mesh: json.meshes.length - 1 });
  }
  json.buffers = [{ byteLength: offset }];
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc(-text.length & 3, " ")]);
  const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
  [0x46546c67, 2, 28 + text.length + offset, text.length, 0x4e4f534a].forEach((value, i) => head.writeUInt32LE(value, i * 4));
  [offset, 0x004e4942].forEach((value, i) => binHead.writeUInt32LE(value, i * 4));
  return Buffer.concat([head, text, binHead, ...chunks]);
}
