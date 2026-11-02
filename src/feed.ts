/**
 * Endless feed over a finite collection.
 *
 * The feed is an infinite sequence of "laps". Each lap is a full shuffle of
 * the collection, derived deterministically from (seed, lap), so position
 * `offset` always maps to the same item for the same seed and collection.
 * A cursor only has to carry the seed and the offset: no server state.
 */

export const MAX_SEED_LENGTH = 64;
const CURSOR_VERSION = "1";

export interface Cursor {
  seed: string;
  offset: number;
}

export class InvalidCursorError extends Error {}

export function encodeCursor({ seed, offset }: Cursor): string {
  return Buffer.from(`${CURSOR_VERSION}:${offset}:${seed}`).toString("base64url");
}

export function decodeCursor(raw: string): Cursor {
  let text: string;
  try {
    text = Buffer.from(raw, "base64url").toString("utf8");
  } catch {
    throw new InvalidCursorError("cursor is not valid base64url");
  }
  const [version, offsetText, ...seedParts] = text.split(":");
  const seed = seedParts.join(":");
  const offset = Number(offsetText);
  if (version !== CURSOR_VERSION || !/^\d+$/.test(offsetText ?? "") || !Number.isSafeInteger(offset)) {
    throw new InvalidCursorError("cursor is malformed");
  }
  if (!isValidSeed(seed)) throw new InvalidCursorError("cursor seed is malformed");
  return { seed, offset };
}

export function isValidSeed(seed: string): boolean {
  return seed.length > 0 && seed.length <= MAX_SEED_LENGTH && /^[\w.-]+$/.test(seed);
}

// FNV-1a: small, fast, good enough to spread seeds for a PRNG.
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32 PRNG.
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates permutation of [0, n) for one lap of the feed. */
export function lapOrder(n: number, seed: string, lap: number): Uint32Array {
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const rand = prng(hash32(`${seed}#${lap}`));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  return order;
}

/** Returns `limit` items starting at `offset`, crossing lap boundaries as needed. */
export function page<T>(items: readonly T[], seed: string, offset: number, limit: number): T[] {
  const n = items.length;
  if (n === 0) return [];
  const out: T[] = [];
  let lap = -1;
  let order: Uint32Array | undefined;
  for (let pos = offset; pos < offset + limit; pos++) {
    const posLap = Math.floor(pos / n);
    if (posLap !== lap) {
      lap = posLap;
      order = lapOrder(n, seed, lap);
    }
    out.push(items[order![pos % n]!]!);
  }
  return out;
}
