// Lighting values, ranges and presets. Pure data so it can be unit tested.

export const FACTORY_LIGHTING = Object.freeze({
  exposure: 0.5,
  keyDistance: 1,
  ambient: 0.35,
  key: 3.4,
  fill: 0.25,
  azimuth: -55,
  elevation: 32,
  keyColor: '#ffffff',
  fillColor: '#c8dcff',
  rim: 1.2,
  shadowStrength: 0.3,
  groundShadow: true,
  preset: 'dramatic',
});

/** [min, max, step, label] for every numeric control. */
export const LIGHTING_RANGES = Object.freeze({
  exposure: [0.1, 2.5, 0.05, 'Exposure'],
  keyDistance: [0.4, 2.5, 0.05, 'Key distance'],
  ambient: [0, 3, 0.05, 'Ambient'],
  key: [0, 5, 0.05, 'Key light'],
  fill: [0, 3, 0.05, 'Fill light'],
  azimuth: [-180, 180, 1, 'Key azimuth'],
  elevation: [5, 85, 1, 'Key elevation'],
  rim: [0, 3, 0.05, 'Rim light'],
  shadowStrength: [0, 1, 0.05, 'Shadow strength'],
});

const preset = (ambient, key, fill, rim, azimuth, elevation) =>
  Object.freeze({ ambient, key, fill, rim, azimuth, elevation });

export const LIGHTING_PRESETS = Object.freeze({
  studio: preset(1.1, 2, 1, 0.65, 35, 48),
  soft: preset(1.65, 1.1, 1.25, 0.25, 25, 65),
  dramatic: preset(0.35, 3.4, 0.25, 1.2, -55, 32),
  neutral: preset(1.3, 1.35, 0.8, 0.35, 45, 55),
});

const PRESET_KEYS = Object.keys(LIGHTING_PRESETS.studio);

/**
 * Validate a partial lighting object and clamp numbers into range.
 * A named preset expands to its values; explicit values win over it.
 * Throws on unknown keys or wrong types.
 */
export function sanitizeLighting(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Lighting must be an object.');
  }
  const out = {};
  if (input.preset !== undefined && input.preset !== 'custom') {
    const values = LIGHTING_PRESETS[input.preset];
    if (!values) throw new TypeError('Unknown lighting preset: ' + input.preset);
    Object.assign(out, values, { preset: input.preset });
  }
  for (const [key, value] of Object.entries(input)) {
    if (key === 'preset') continue;
    const range = LIGHTING_RANGES[key];
    if (range) {
      if (!Number.isFinite(value)) throw new TypeError(key + ' must be a number.');
      out[key] = Math.min(range[1], Math.max(range[0], value));
    } else if (key === 'keyColor' || key === 'fillColor') {
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
        throw new TypeError(key + ' must be a #rrggbb color.');
      }
      out[key] = value.toLowerCase();
    } else if (key === 'groundShadow') {
      if (typeof value !== 'boolean') throw new TypeError('groundShadow must be true or false.');
      out[key] = value;
    } else {
      throw new TypeError('Unknown lighting setting: ' + key);
    }
  }
  return out;
}

/** Which preset name the values correspond to after an edit. */
export function presetNameFor(lighting) {
  const current = LIGHTING_PRESETS[lighting.preset];
  return current && PRESET_KEYS.every(key => lighting[key] === current[key]) ? lighting.preset : 'custom';
}

/** Saved values are applied key by key so one bad entry cannot reset the rest. */
export function mergeSavedLighting(base, saved) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(saved || {})) {
    if (value === null || value === undefined) continue;
    if (key === 'preset') {
      if (value === 'custom' || LIGHTING_PRESETS[value]) merged.preset = value;
      continue;
    }
    try {
      Object.assign(merged, sanitizeLighting({ [key]: value }));
    } catch {
      // Keep the base value for an unreadable entry.
    }
  }
  return merged;
}
