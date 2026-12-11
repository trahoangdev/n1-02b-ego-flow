import type { QuatWxyz } from '../types/dataset';
/** Three.js and SciPy accept xyzw; domain and nuScenes use wxyz. */
export const toXyzw = ([w, x, y, z]: QuatWxyz): [number, number, number, number] => [x, y, z, w];
export const fromXyzw = ([x, y, z, w]: [number, number, number, number]): QuatWxyz => [w, x, y, z];
