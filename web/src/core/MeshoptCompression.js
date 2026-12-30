/**
 * Meshopt GLB export integration for Three.js r170 GLTFExporter.
 *
 * Uses meshoptimizer v0.18 to match the decoder bundled by Three.js r170.
 * The output uses the ratified EXT_meshopt_compression extension (v0 bitstream).
 * Uncompressed buffer views are retained in the GLB BIN chunk; compressed views
 * reference a required fallback buffer placeholder as specified by Khronos.
 */
import { MeshoptEncoder } from '../../../three/examples/jsm/libs/meshopt_encoder.module.js';

const EXTENSION = 'EXT_meshopt_compression';
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const align4 = value => (value + 3) & ~3;

function accessorViewMetadata(json, accessorIndices) {
  const componentSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const componentCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  const map = new Map();
  for (const accessorIndex of accessorIndices) {
    const accessor = json.accessors?.[accessorIndex];
    if (!accessor || !Number.isInteger(accessor.bufferView) || (accessor.byteOffset || 0) !== 0) continue;
    const size = componentSizes[accessor.componentType] * componentCounts[accessor.type];
    if (!Number.isInteger(size) || size < 4 || size > 256 || size % 4 !== 0 || !Number.isInteger(accessor.count)) continue;
    const previous = map.get(accessor.bufferView);
    if (previous && (previous.count !== accessor.count || previous.size !== size)) {
      map.set(accessor.bufferView, null);
    } else if (previous !== null) {
      map.set(accessor.bufferView, { count: accessor.count, size, mode: 'ATTRIBUTES' });
    }
  }
  return map;
}

function meshAttributeViewMetadata(json) {
  const accessorIndices = [];
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      accessorIndices.push(...Object.values(primitive.attributes || {}));
      for (const target of primitive.targets || []) accessorIndices.push(...Object.values(target));
    }
  }
  return accessorViewMetadata(json, accessorIndices);
}

function animationViewMetadata(json) {
  const componentSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const componentCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  const map = new Map();
  for (const animation of json.animations || []) {
    for (const sampler of animation.samplers || []) {
      for (const accessorIndex of [sampler.input, sampler.output]) {
        const accessor = json.accessors?.[accessorIndex];
        if (!accessor || !Number.isInteger(accessor.bufferView) || (accessor.byteOffset || 0) !== 0) continue;
        const size = componentSizes[accessor.componentType] * componentCounts[accessor.type];
        if (!Number.isInteger(size) || size < 4 || size > 256 || size % 4 !== 0 || !Number.isInteger(accessor.count)) continue;
        const previous = map.get(accessor.bufferView);
        if (previous && (previous.count !== accessor.count || previous.size !== size)) {
          map.set(accessor.bufferView, null);
        } else if (previous !== null) {
          map.set(accessor.bufferView, { count: accessor.count, size, mode: 'ATTRIBUTES' });
        }
      }
    }
  }
  return map;
}

function indexViewMetadata(json) {
  const map = new Map();
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if (!Number.isInteger(primitive.indices)) continue;
      const accessor = json.accessors?.[primitive.indices];
      if (!accessor || !Number.isInteger(accessor.bufferView)) continue;
      const size = accessor.componentType === 5123 ? 2 : accessor.componentType === 5125 ? 4 : 0;
      if (!size || !Number.isInteger(accessor.count)) continue;
      const mode = (primitive.mode ?? 4) === 4 ? 'TRIANGLES' : 'INDICES';
      const previous = map.get(accessor.bufferView);
      if (previous && (previous.count !== accessor.count || previous.size !== size || previous.mode !== mode)) {
        map.set(accessor.bufferView, null);
      } else if (previous !== null) {
        map.set(accessor.bufferView, { count: accessor.count, size, mode });
      }
    }
  }
  return map;
}

export async function compressMeshoptWriter(writer, encoder = MeshoptEncoder) {
  if (!writer?.json || !Array.isArray(writer.buffers)) throw new TypeError('A GLTFExporter writer is required.');
  await encoder.ready;
  const json = writer.json;
  const views = json.bufferViews || [];
  const source = new Uint8Array(await new Blob(writer.buffers).arrayBuffer());
  const indices = indexViewMetadata(json);
  const vertexViews = meshAttributeViewMetadata(json);
  const animationViews = animationViewMetadata(json);
  const plans = [];
  let compressedViews = 0;
  let originalCompressedBytes = 0;
  let compressedBytes = 0;

  for (let index = 0; index < views.length; index++) {
    const view = views[index];
    if (!view || (view.buffer ?? 0) !== 0) continue;
    let count = 0, stride = 0, mode = '';
    if (view.target === ARRAY_BUFFER) {
      if (Number.isInteger(view.byteStride)) {
        stride = view.byteStride;
        if (stride < 4 || stride > 256 || stride % 4 !== 0 || view.byteLength % stride !== 0) continue;
        count = view.byteLength / stride;
        mode = 'ATTRIBUTES';
      } else {
        const metadata = vertexViews.get(index);
        if (!metadata || view.byteLength !== metadata.count * metadata.size) continue;
        ({ count, size: stride, mode } = metadata);
      }
    } else if (view.target === ELEMENT_ARRAY_BUFFER) {
      const metadata = indices.get(index);
      if (!metadata || (metadata.mode === 'TRIANGLES' && metadata.count % 3 !== 0) || view.byteLength !== metadata.count * metadata.size) continue;
      ({ count, size: stride, mode } = metadata);
    } else {
      const metadata = animationViews.get(index);
      if (!metadata || view.byteLength !== metadata.count * metadata.size) continue;
      ({ count, size: stride, mode } = metadata);
    }
    const offset = view.byteOffset || 0;
    if (!Number.isInteger(offset) || offset < 0 || offset + view.byteLength > source.byteLength) {
      throw new Error('A GLB buffer view points outside the exporter buffer.');
    }
    const raw = source.subarray(offset, offset + view.byteLength);
    const encoded = encoder.encodeGltfBuffer(raw, count, stride, mode);
    if (!(encoded instanceof Uint8Array) || encoded.byteLength === 0) {
      throw new Error('Meshopt encoder returned an invalid buffer.');
    }
    if (encoded.byteLength >= raw.byteLength) continue;
    plans.push({ index, raw, encoded, count, stride, mode, originalOffset: offset });
    compressedViews++;
    originalCompressedBytes += raw.byteLength;
    compressedBytes += encoded.byteLength;
  }

  if (!compressedViews) {
    return {
      compressedViews: 0, originalCompressedBytes: 0, compressedBytes: 0,
      originalBytes: source.byteLength, outputBytes: source.byteLength, savedBytes: 0
    };
  }

  const pieces = [];
  let outputOffset = 0;
  const planByIndex = new Map(plans.map(plan => [plan.index, plan]));
  for (let index = 0; index < views.length; index++) {
    const view = views[index];
    if (!view || (view.buffer ?? 0) !== 0) continue;
    const plan = planByIndex.get(index);
    if (plan) {
      outputOffset = align4(outputOffset);
      view.extensions = { ...(view.extensions || {}), [EXTENSION]: {
        buffer: 0, byteOffset: outputOffset, byteLength: plan.encoded.byteLength,
        byteStride: plan.stride, count: plan.count, mode: plan.mode, filter: 'NONE'
      }};
      // Required extension: this buffer is a valid placeholder for the omitted
      // uncompressed view. Its byteLength covers the original fallback layout.
      view.buffer = 1;
      view.byteOffset = plan.originalOffset;
      pieces.push({ offset: outputOffset, bytes: plan.encoded });
      outputOffset += plan.encoded.byteLength;
    } else {
      const offset = view.byteOffset || 0;
      const raw = source.subarray(offset, offset + view.byteLength);
      outputOffset = align4(outputOffset);
      view.buffer = 0;
      view.byteOffset = outputOffset;
      pieces.push({ offset: outputOffset, bytes: raw });
      outputOffset += raw.byteLength;
    }
  }

  const binary = new Uint8Array(align4(outputOffset));
  for (const piece of pieces) binary.set(piece.bytes, piece.offset);
  json.buffers = [
    { byteLength: binary.byteLength },
    { byteLength: source.byteLength }
  ];
  writer.buffers = [binary.buffer];
  writer.byteOffset = binary.byteLength;
  writer.extensionsUsed[EXTENSION] = true;
  writer.extensionsRequired[EXTENSION] = true;

  return {
    compressedViews, originalCompressedBytes, compressedBytes,
    originalBytes: source.byteLength, outputBytes: binary.byteLength,
    savedBytes: source.byteLength - binary.byteLength
  };
}


async function compressMeshoptWriterInWorker(writer) {
  const source = await new Blob(writer.buffers).arrayBuffer();
  const worker = new Worker(new URL('./MeshoptCompressionWorker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      callback(value);
    };
    worker.onmessage = event => {
      const result = event.data;
      if (!result?.ok) {
        finish(reject, new Error(result?.error || 'Meshopt compression worker failed.'));
        return;
      }
      writer.json = result.json;
      writer.buffers = [result.binary];
      writer.byteOffset = result.binary.byteLength;
      Object.assign(writer.extensionsUsed, result.extensionsUsed || {});
      Object.assign(writer.extensionsRequired, result.extensionsRequired || {});
      finish(resolve, result.stats);
    };
    worker.onerror = event => finish(reject, new Error(event.message || 'Meshopt compression worker failed.'));
    worker.onmessageerror = () => finish(reject, new Error('Meshopt compression worker returned an unreadable response.'));
    try {
      worker.postMessage({ json: writer.json, source }, [source]);
    } catch (error) {
      finish(reject, error);
    }
  });
}

function parseGlb(glb) {
  const buffer = glb instanceof ArrayBuffer
    ? glb
    : ArrayBuffer.isView(glb)
      ? glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength)
      : null;
  if (!buffer || buffer.byteLength < 20) throw new TypeError('A complete GLB ArrayBuffer is required.');
  const bytes = new Uint8Array(buffer);
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== buffer.byteLength) {
    throw new Error('Meshopt export requires a valid GLB 2.0 container.');
  }
  const jsonLength = header.getUint32(12, true);
  if (header.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength + 8 > buffer.byteLength) {
    throw new Error('The GLB JSON chunk is missing or malformed.');
  }
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)).trim());
  const binHeader = 20 + jsonLength;
  const binLength = header.getUint32(binHeader, true);
  if (header.getUint32(binHeader + 4, true) !== 0x004e4942 ||
      binHeader + 8 + binLength > buffer.byteLength) {
    throw new Error('The GLB binary chunk is missing or malformed.');
  }
  if (!Array.isArray(json.buffers) || json.buffers.length !== 1 || json.buffers[0].uri) {
    throw new Error('Meshopt export currently requires a single embedded GLB buffer.');
  }
  const binary = bytes.slice(binHeader + 8, binHeader + 8 + binLength);
  return { buffer, json, binary };
}

function buildGlb(json, binaryBuffer) {
  const binary = binaryBuffer instanceof Uint8Array ? binaryBuffer : new Uint8Array(binaryBuffer);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = align4(jsonBytes.byteLength);
  const binLength = align4(binary.byteLength);
  const totalLength = 12 + 8 + jsonLength + 8 + binLength;
  const output = new Uint8Array(totalLength);
  const header = new DataView(output.buffer);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, totalLength, true);
  header.setUint32(12, jsonLength, true);
  header.setUint32(16, 0x4e4f534a, true);
  output.fill(0x20, 20, 20 + jsonLength);
  output.set(jsonBytes, 20);
  const binHeader = 20 + jsonLength;
  header.setUint32(binHeader, binLength, true);
  header.setUint32(binHeader + 4, 0x004e4942, true);
  output.set(binary, binHeader + 8);
  return output.buffer;
}

/**
 * Compress a completed GLB after Three.js has finished writing it.
 *
 * Three.js r170 invokes the global afterParse plugin hook without awaiting a
 * promise returned by that hook. Compression therefore must run after
 * parseAsync resolves, not inside an async exporter plugin.
 */
export async function compressMeshoptGlb(glb, options = {}) {
  const parsed = parseGlb(glb);
  const writer = {
    json: parsed.json,
    buffers: [parsed.binary.buffer],
    byteOffset: parsed.binary.byteLength,
    extensionsUsed: Object.fromEntries((parsed.json.extensionsUsed || []).map(name => [name, true])),
    extensionsRequired: Object.fromEntries((parsed.json.extensionsRequired || []).map(name => [name, true]))
  };
  const useWorker = options.useWorker !== false && typeof Worker !== 'undefined';
  const stats = useWorker
    ? await compressMeshoptWriterInWorker(writer)
    : await compressMeshoptWriter(writer, options.encoder || MeshoptEncoder);

  if (!stats.compressedViews) return { buffer: parsed.buffer, stats };
  writer.json.extensionsUsed = Object.keys(writer.extensionsUsed);
  writer.json.extensionsRequired = Object.keys(writer.extensionsRequired);
  return { buffer: buildGlb(writer.json, writer.buffers[0]), stats };
}
