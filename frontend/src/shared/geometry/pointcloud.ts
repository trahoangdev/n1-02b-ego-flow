export type PointColorMode = 'uniform' | 'height' | 'intensity';

export type DecodedPointCloud = {
  positions: Float32Array;
  intensities: Float32Array;
  count: number;
};

/** Wire format is little-endian float32 x,y,z,intensity (16 bytes/point). */
export function decodePointCloud(buffer: ArrayBuffer): DecodedPointCloud {
  if (buffer.byteLength % 16 !== 0) throw new Error('Invalid XYZI point cloud buffer');
  const count = buffer.byteLength / 16;
  const view = new DataView(buffer);
  const positions = new Float32Array(count * 3);
  const intensities = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const base = i * 16;
    positions[i * 3] = view.getFloat32(base, true);
    positions[i * 3 + 1] = view.getFloat32(base + 4, true);
    positions[i * 3 + 2] = view.getFloat32(base + 8, true);
    intensities[i] = view.getFloat32(base + 12, true);
  }
  return { positions, intensities, count };
}

/** Backwards-compatible XYZ position decoder. */
export function decodePositions(buffer: ArrayBuffer): Float32Array {
  return decodePointCloud(buffer).positions;
}

/**
 * Builds an RGB Float32Array (3 floats/point in [0..1]) for Three.js vertexColors
 * using CVAT-style 3D point cloud coloring (Height Z ramp, Intensity ramp, or Uniform).
 */
export function computePointCloudColors(
  positions: Float32Array,
  intensities: Float32Array | undefined,
  mode: PointColorMode,
  groundZ = -1.5,
): Float32Array {
  const count = Math.floor(positions.length / 3);
  const colors = new Float32Array(count * 3);

  if (mode === 'uniform') {
    for (let i = 0; i < count; i++) {
      colors[i * 3] = 0.502;
      colors[i * 3 + 1] = 0.863;
      colors[i * 3 + 2] = 0.82;
    }
    return colors;
  }

  if (mode === 'intensity' && intensities && intensities.length === count) {
    // Normalize adaptively across [0..1] or [0..255] nuScenes reflectance scale
    let maxVal = 1e-6;
    for (let i = 0; i < count; i++) {
      if (intensities[i] > maxVal) maxVal = intensities[i];
    }
    const scale = maxVal > 1.5 ? 1 / Math.min(255, maxVal) : 1;
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, Math.max(0, intensities[i] * scale));
      // Cool dark-blue -> cyan -> bright warm-gold high reflectance
      colors[i * 3] = 0.18 + 0.82 * Math.pow(t, 0.85);
      colors[i * 3 + 1] = 0.38 + 0.58 * Math.sin(t * Math.PI * 0.65);
      colors[i * 3 + 2] = 0.62 + 0.32 * (1 - t);
    }
    return colors;
  }

  // Height (Z) mode: groundZ - 0.3m (slate-blue road) -> groundZ + 0.5m (teal) -> groundZ + 2.5m (amber/coral)
  const minZ = groundZ - 0.25;
  const spanZ = 3.0;
  for (let i = 0; i < count; i++) {
    const z = positions[i * 3 + 2];
    const t = Math.min(1, Math.max(0, (z - minZ) / spanZ));
    if (t < 0.5) {
      const u = t * 2;
      colors[i * 3] = 0.22 + 0.15 * u;
      colors[i * 3 + 1] = 0.45 + 0.45 * u;
      colors[i * 3 + 2] = 0.68 + 0.18 * u;
    } else {
      const u = (t - 0.5) * 2;
      colors[i * 3] = 0.37 + 0.61 * u;
      colors[i * 3 + 1] = 0.90 - 0.22 * u;
      colors[i * 3 + 2] = 0.86 - 0.58 * u;
    }
  }
  return colors;
}
