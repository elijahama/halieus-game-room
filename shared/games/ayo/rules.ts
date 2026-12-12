// The board is numbered in sowing order. The upper row is drawn in reverse.
const rows = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11]] as const;
export type AyoFrame = { pits: number[]; activePit: number; kind: "pickup" | "drop" | "capture" };

export function ownsHouse(seat: 0 | 1, pit: number) {
  return Number.isInteger(pit) && Math.floor(pit / 6) === seat;
}

export function hasSeeds(pits: readonly number[], seat: 0 | 1) {
  return rows[seat].some(i => pits[i] > 0);
}

/** One relay move. The server applies its result, the viewer can replay its frames. */
export function sowAyo(source: readonly number[], seat: 0 | 1, start: number, frames?: AyoFrame[]) {
  if (!ownsHouse(seat, start) || !source[start]) return null;
  const pits = [...source];
  let cursor = start;
  let hand = pits[start];
  pits[start] = 0;
  frames?.push({ pits: [...pits], activePit: start, kind: "pickup" });
  // A repeated relay pickup has the same cursor, seeds in hand and board.
  // It can never reach an empty house. Keep an independent work bound too.
  const pickups = new Set<string>();
  let steps = 0;
  while (hand > 0) {
    if (++steps > 8192) return null;
    cursor = (cursor + 1) % 12;
    if (cursor === start) continue;
    pits[cursor]++;
    hand--;
    frames?.push({ pits: [...pits], activePit: cursor, kind: "drop" });
    if (!hand && pits[cursor] > 1) {
      const key = cursor + ":" + pits.join(",");
      if (pickups.has(key)) return null;
      pickups.add(key);
      hand = pits[cursor];
      pits[cursor] = 0;
      frames?.push({ pits: [...pits], activePit: cursor, kind: "pickup" });
    }
  }
  let captured = 0;
  const facing = 11 - cursor;
  if (ownsHouse(seat, cursor) && pits[facing] > 0) {
    // Both houses are emptied. Credit the landing seed as well as the facing seeds.
    captured = pits[cursor] + pits[facing];
    pits[facing] = pits[cursor] = 0;
    frames?.push({ pits: [...pits], activePit: facing, kind: "capture" });
  }
  return { pits, last: cursor, captured };
}

export function legalAyoPits(pits: readonly number[], seat: 0 | 1) {
  const candidates: number[] = rows[seat].filter(i => pits[i] > 0 && sowAyo(pits, seat, i) !== null);
  const opponent = seat === 0 ? 1 : 0;
  if (hasSeeds(pits, opponent)) return candidates;
  const feeding = candidates.filter(i => {
    const result = sowAyo(pits, seat, i);
    return result && hasSeeds(result.pits, opponent);
  });
  return feeding.length ? feeding : candidates;
}
