/** Independent local hardware signal providers. NativeRelay is optional. */

// NativeRelay owns the canonical contract ID. Accept the former GLB Viewer ID
// only as a compatibility path for older installed NativeRelay builds.
const HARDWARE_PROFILE_CONTRACT_IDS = new Set([
  'nativerelay.hardware-profile',
  'glb-viewer.hardware-profile'
]);

export class NativeRelayHardwareProvider {
  constructor({ endpoint = '/__hardware/profile', fetchImpl = globalThis.fetch, timeoutMs = 4500 } = {}) {
    this.endpoint = endpoint; this.fetchImpl = fetchImpl; this.timeoutMs = timeoutMs;
  }
  async getProfile() {
    if (typeof this.fetchImpl !== 'function') return unavailable('fetch_unavailable');
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    try {
      const response = await this.fetchImpl(this.endpoint, { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller?.signal });
      if (!response.ok) return unavailable('http_' + response.status);
      const profile = await response.json();
      if (!isHardwareProfile(profile)) return unavailable('invalid_contract');
      return { available: true, status: 'available', profile };
    } catch (error) {
      return unavailable(error?.name === 'AbortError' ? 'timeout' : 'provider_unavailable');
    } finally { if (timeout !== null) clearTimeout(timeout); }
  }
}
export class BrowserCapabilityProvider {
  getCapabilities({ renderer, canvas = renderer?.domElement } = {}) {
    let gl;
    try { gl = renderer?.getContext?.() || null; } catch { return browserUnavailable('webgl_context_error'); }
    if (!gl) return browserUnavailable('webgl_unavailable');
    try {
      if (gl.isContextLost?.()) return browserUnavailable('webgl_context_lost');
      let debugInfo = null;
      try { debugInfo = gl.getExtension('WEBGL_debug_renderer_info'); } catch {}
      const attributes = gl.getContextAttributes?.() || {};
      const parameter = key => { try { return gl.getParameter(key); } catch { return null; } };
      return { available: true, status: 'available', webgl: {
        version: parameter(gl.VERSION), shadingLanguageVersion: parameter(gl.SHADING_LANGUAGE_VERSION),
        maxTextureSize: finiteOrNull(parameter(gl.MAX_TEXTURE_SIZE)),
        maxCubeMapTextureSize: finiteOrNull(parameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)),
        maxRenderbufferSize: finiteOrNull(parameter(gl.MAX_RENDERBUFFER_SIZE)),
        maxVertexAttribs: finiteOrNull(parameter(gl.MAX_VERTEX_ATTRIBS)),
        renderer: debugInfo ? parameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null,
        vendor: debugInfo ? parameter(debugInfo.UNMASKED_VENDOR_WEBGL) : null,
        antialias: attributes.antialias === true,
        pixelRatio: typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1,
        viewportWidth: canvas?.clientWidth || null, viewportHeight: canvas?.clientHeight || null
      }};
    } catch { return browserUnavailable('webgl_context_error'); }
  }
}
function finiteOrNull(value) { return Number.isFinite(value) ? value : null; }
function browserUnavailable(reason) { return { available: false, status: reason, webgl: null }; }
function unavailable(reason) { return { available: false, status: reason, profile: null }; }

export function isHardwareProfile(value) {
  const metadata = value?.metadata;
  if (!value || typeof value !== 'object' || !metadata || typeof metadata !== 'object') return false;
  if (!HARDWARE_PROFILE_CONTRACT_IDS.has(metadata.contract_id)) return false;

  // NativeRelay versions the public profile contract separately from the
  // resource-snapshot schema. Accept compatible 1.x contract revisions, but
  // do not silently consume an unknown major or snapshot schema.
  const version = typeof metadata.contract_version === 'string'
    ? metadata.contract_version.match(/^(\d+)\.(\d+)\.(\d+)$/)
    : null;
  const isLegacyContract = metadata.contract_id === 'glb-viewer.hardware-profile';
  if (!version || Number(version[1]) !== 1) return false;
  if (isLegacyContract) {
    // Compatibility is intentionally limited to the old consumer-specific
    // shape; it is not accepted as a current NativeRelay contract.
    return Boolean(
      value.cpu && typeof value.cpu === 'object' &&
      value.memory && typeof value.memory === 'object' &&
      Array.isArray(value.gpus)
    );
  }

  // Match the required v1 fields from NativeRelay's published JSON Schema.
  // This rejects truncated or misrouted JSON instead of treating it as a
  // trustworthy hardware profile.
  const isRecord = item => item !== null && typeof item === 'object' && !Array.isArray(item);
  const nonEmptyString = item => typeof item === 'string' && item.trim().length > 0;
  return Boolean(
    metadata.provider === 'NativeRelay' &&
    metadata.schema_version === 1 &&
    value.schema_version === 1 &&
    nonEmptyString(metadata.collected_at) &&
    nonEmptyString(metadata.collector) &&
    nonEmptyString(metadata.platform) &&
    isRecord(value.os) &&
    nonEmptyString(value.os.name) &&
    nonEmptyString(value.os.version) &&
    nonEmptyString(value.os.architecture) &&
    nonEmptyString(value.os.availability) &&
    isRecord(value.cpu) &&
    nonEmptyString(value.cpu.vendor) &&
    nonEmptyString(value.cpu.brand) &&
    Number.isInteger(value.cpu.logical_count) && value.cpu.logical_count >= 0 &&
    nonEmptyString(value.cpu.availability) &&
    isRecord(value.memory) &&
    Number.isInteger(value.memory.total_bytes) && value.memory.total_bytes >= 0 &&
    nonEmptyString(value.memory.availability) &&
    Array.isArray(value.gpus) &&
    value.gpus.every(gpu => isRecord(gpu) && nonEmptyString(gpu.vendor) &&
      nonEmptyString(gpu.model) && nonEmptyString(gpu.availability))
  );
}
