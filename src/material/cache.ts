/** 皮料程序化贴图的进程内缓存（按影响外观的字段签名） */
import type { Leather } from '../core/types';
import { generateLeatherMaps, type LeatherMaps } from './maps';

const cache = new Map<string, LeatherMaps>();

export function leatherMapsKey(l: Leather): string {
  return `${l.id}|${l.colorHex}|${l.texture}|${l.gloss}|${l.thicknessMm}|${l.grainScaleMm}|${l.seed}`;
}

export function getLeatherMaps(l: Leather): LeatherMaps {
  const key = leatherMapsKey(l);
  let m = cache.get(key);
  if (!m) {
    m = generateLeatherMaps(l, 512);
    cache.set(key, m);
  }
  return m;
}

export function invalidateLeatherCache(): void {
  cache.clear();
}
