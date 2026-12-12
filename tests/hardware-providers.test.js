import test from 'node:test';
import assert from 'node:assert/strict';
import { isHardwareProfile, NativeRelayHardwareProvider } from '../src/core/HardwareProviders.js';
import { evaluateAdaptiveQuality } from '../src/core/AdaptiveQualityPolicy.js';

function hardwareProfile(contractId = 'nativerelay.hardware-profile') {
  return {
    metadata: {
      contract_id: contractId,
      contract_version: '1.0.0',
      schema_version: 1,
      provider: 'NativeRelay'
    },
    cpu: { brand: 'Example CPU', logical_count: 8 },
    memory: { total_bytes: 16 * 1024 ** 3, available_bytes: null, availability: 'available' },
    gpus: []
  };
}

test('accepts the current consumer-neutral NativeRelay hardware contract', () => {
  assert.equal(isHardwareProfile(hardwareProfile()), true);
});

test('accepts the former GLB Viewer contract ID for installed-version compatibility', () => {
  assert.equal(isHardwareProfile(hardwareProfile('glb-viewer.hardware-profile')), true);
});

test('does not reject valid profiles merely because optional measurements are null', () => {
  const profile = hardwareProfile();
  profile.memory.available_bytes = null;
  profile.power = { source: 'unknown', battery: { present: false, charge_percent: null } };
  assert.equal(isHardwareProfile(profile), true);
});

test('rejects unknown contract IDs and malformed profile shapes', () => {
  assert.equal(isHardwareProfile(hardwareProfile('other.hardware-profile')), false);
  assert.equal(isHardwareProfile({ ...hardwareProfile(), gpus: {} }), false);
  assert.equal(isHardwareProfile(null), false);
  assert.equal(isHardwareProfile({ metadata: { contract_id: 'nativerelay.hardware-profile' } }), false);
});

test('NativeRelayHardwareProvider accepts the current NativeRelay profile response', async () => {
  const profile = hardwareProfile();
  const provider = new NativeRelayHardwareProvider({
    fetchImpl: async (url, options) => {
      assert.equal(url, '/__hardware/profile');
      assert.equal(options.cache, 'no-store');
      return { ok: true, json: async () => profile };
    }
  });

  const result = await provider.getProfile();
  assert.equal(result.available, true);
  assert.equal(result.status, 'available');
  assert.equal(result.profile, profile);
});

test('NativeRelayHardwareProvider degrades cleanly for an unsupported contract', async () => {
  const provider = new NativeRelayHardwareProvider({
    fetchImpl: async () => ({
      ok: true,
      json: async () => hardwareProfile('unknown.hardware-profile')
    })
  });

  const result = await provider.getProfile();
  assert.equal(result.available, false);
  assert.equal(result.status, 'invalid_contract');
  assert.equal(result.profile, null);
});

test('adaptive quality treats null NativeRelay readings as unknown, not zero or weak hardware', () => {
  const result = evaluateAdaptiveQuality({
    nativeRelay: { available: true, profile: hardwareProfile() },
    browser: { available: true, webgl: { maxTextureSize: 8192 } },
    performance: { frame: { p95FrameMs: null, sampleCount: 0 } }
  });

  assert.equal(result.level, 'balanced');
  assert.deepEqual(result.reasons, []);
  assert.equal(result.signals.memoryPressure, null);
});

test('a partial dynamic resource snapshot is not accepted as a static hardware profile', () => {
  const partialSnapshot = {
    schema_version: 1,
    ready: false,
    metric_availability: {
      cpu_usage_percent: 'initializing',
      disk_read_bytes_per_sec: 'initializing',
      network_recv_bytes_per_sec: 'initializing'
    }
  };

  assert.equal(isHardwareProfile(partialSnapshot), false);
});

test('unsupported or permission-denied memory values never become a low-memory signal', () => {
  for (const availability of ['unsupported', 'permission_denied', 'unavailable', 'initializing']) {
    const profile = hardwareProfile();
    profile.memory = { total_bytes: 16 * 1024 ** 3, available_bytes: 0, availability };
    const result = evaluateAdaptiveQuality({
      nativeRelay: { available: true, profile },
      browser: { available: true, webgl: { maxTextureSize: 8192 } },
      performance: { frame: { p95FrameMs: null, sampleCount: 0 } }
    });
    assert.equal(result.level, 'balanced', availability);
    assert.equal(result.signals.memoryPressure, null, availability);
    assert.deepEqual(result.reasons, [], availability);
  }
});

test('an unsupported NativeRelay profile alone does not count as usable hardware evidence', () => {
  const profile = hardwareProfile();
  profile.cpu = { brand: 'unknown', logical_count: 0, availability: 'unsupported' };
  profile.memory = { total_bytes: 0, available_bytes: 0, availability: 'unsupported' };
  profile.gpus = [];
  const result = evaluateAdaptiveQuality({
    nativeRelay: { available: true, profile },
    browser: { available: false },
    performance: { frame: { p95FrameMs: null, sampleCount: 0 } }
  });
  assert.equal(result.level, 'conservative');
  assert.deepEqual(result.reasons, ['no_capability_signals_available']);
  assert.equal(result.signals.nativeRelay, 'unavailable');
});

test('available memory can inform the recommendation while null readings stay neutral', () => {
  const profile = hardwareProfile();
  profile.memory = { total_bytes: 16 * 1024 ** 3, available_bytes: 1024 ** 3, availability: 'available' };
  const result = evaluateAdaptiveQuality({
    nativeRelay: { available: true, profile },
    browser: { available: true, webgl: { maxTextureSize: 8192 } },
    performance: { frame: { p95FrameMs: null, sampleCount: 0 } }
  });
  assert.equal(result.level, 'conservative');
  assert.equal(result.signals.memoryPressure, 0.063);
  assert.deepEqual(result.reasons, ['low_available_system_memory']);
});

test('rejects incompatible NativeRelay contract majors and profile schema versions', () => {
  const incompatibleMajor = hardwareProfile();
  incompatibleMajor.metadata.contract_version = '2.0.0';
  assert.equal(isHardwareProfile(incompatibleMajor), false);

  const incompatibleSchema = hardwareProfile();
  incompatibleSchema.metadata.schema_version = 2;
  assert.equal(isHardwareProfile(incompatibleSchema), false);
});

test('accepts additive compatible NativeRelay 1.x contract revisions', () => {
  const compatible = hardwareProfile();
  compatible.metadata.contract_version = '1.2.3';
  assert.equal(isHardwareProfile(compatible), true);
});

test('accepts the pre-readiness legacy contract when its original schema omits availability metadata', () => {
  const legacy = hardwareProfile('glb-viewer.hardware-profile');
  delete legacy.metadata.schema_version;
  delete legacy.cpu.availability;
  delete legacy.memory.availability;
  assert.equal(isHardwareProfile(legacy), true);
  const result = evaluateAdaptiveQuality({
    nativeRelay: { available: true, profile: legacy },
    browser: { available: false },
    performance: { frame: { p95FrameMs: null, sampleCount: 0 } }
  });
  assert.equal(result.level, 'balanced');
  assert.equal(result.signals.nativeRelay, 'available');
});
