import test from 'node:test';
import assert from 'node:assert/strict';
import { isHardwareProfile, NativeRelayHardwareProvider } from '../src/core/HardwareProviders.js';

function hardwareProfile(contractId = 'nativerelay.hardware-profile') {
  return {
    metadata: {
      contract_id: contractId,
      contract_version: '1.0.0',
      schema_version: 1,
      provider: 'NativeRelay'
    },
    cpu: { brand: 'Example CPU', logical_count: 8 },
    memory: { total_bytes: 16 * 1024 ** 3, available_bytes: null },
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
