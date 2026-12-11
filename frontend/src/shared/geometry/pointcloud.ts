/** Wire format is little-endian float32 x,y,z,intensity; ignore intensity for initial viewer. */
export function decodePositions(buffer: ArrayBuffer): Float32Array {
  if (buffer.byteLength % 16 !== 0) throw new Error('Invalid XYZI point cloud buffer');
  const view = new DataView(buffer);
  const result = new Float32Array(buffer.byteLength / 16 * 3);
  for (let i = 0; i < buffer.byteLength / 16; i++) {
    for (let j = 0; j < 3; j++) result[i * 3 + j] = view.getFloat32(i * 16 + j * 4, true);
  }
  return result;
}
