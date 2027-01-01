/**
 * Gerador pseudoaleatório determinístico (Mulberry32 com hash FNV-1a).
 * Garante que a mesma semente + mesma sequência de intenções produzam exatamente a mesma partida
 * tanto no servidor quanto em testes ou replays futuros.
 */

export function hashSeedToUint32(seed: string | number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (seed >>> 0) || 0x9e3779b9;
  }
  const str = String(seed || 'brazuka-online-seed');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 0x9e3779b9;
}

export function createSeededRng(seed: string | number): () => number {
  let state = hashSeedToUint32(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
