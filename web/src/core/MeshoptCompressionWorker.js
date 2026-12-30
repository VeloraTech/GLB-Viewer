/**
 * Off-main-thread Meshopt encoder worker.
 * Only a copy of the export buffer and its glTF JSON are transferred.
 */
import { compressMeshoptWriter } from './MeshoptCompression.js';

self.addEventListener('message', async event => {
  const { json, source } = event.data || {};
  try {
    if (!json || !(source instanceof ArrayBuffer)) throw new TypeError('Invalid Meshopt worker input.');
    const writer = {
      json, buffers: [source], byteOffset: source.byteLength,
      extensionsUsed: {}, extensionsRequired: {}
    };
    const stats = await compressMeshoptWriter(writer);
    const binary = await new Blob(writer.buffers).arrayBuffer();
    self.postMessage({
      ok: true, json: writer.json, binary, stats,
      extensionsUsed: writer.extensionsUsed,
      extensionsRequired: writer.extensionsRequired
    }, [binary]);
  } catch (error) {
    self.postMessage({ ok: false, error: error?.message || 'Meshopt compression failed.' });
  }
});

export {};
