// The engine's places in the messages' words.
import { LOCATION as L } from "../engine/numbers.mjs";

const PILES = {
  [L.DECK]: "deck",
  [L.HAND]: "hand",
  [L.GRAVE]: "gy",
  [L.REMOVED]: "banished",
  [L.EXTRA]: "extra",
};

/** The two Extra Monster Zones are shared, and count from seat 0's left. */
export function placeOf(seat, location, sequence) {
  const at = (zone, slot, order = 0) => ({
    zone,
    seat,
    slot,
    order,
    host: null,
  });
  if (location === L.MZONE)
    return sequence < 5
      ? at("mz", sequence)
      : at("emz", seat === 0 ? sequence - 5 : 6 - sequence);
  if (location === L.SZONE) {
    if (sequence < 5) return at("st", sequence);
    // 6 and 7 are the Pendulum Zones, which are the row's two ends.
    return sequence === 5 ? at("fz", 0) : at("st", sequence === 6 ? 0 : 4);
  }
  return at(PILES[location] ?? "deck", 0, sequence);
}

/** Whether two places on the field are one zone. The seat of a shared zone is only that of whoever counts it. */
export const isSameZone = (a, b) =>
  a.zone === b.zone &&
  a.slot === b.slot &&
  (a.zone === "emz" || a.seat === b.seat);

/** The zones a mask leaves free. A set bit is a zone that can't be used, and the second half is the other seat's. */
export function freeZones(mask, player) {
  const zones = [];
  const seen = new Set();
  for (const [half, seat] of [player, 1 - player].entries())
    for (const [from, location, count] of [
      [0, L.MZONE, 7],
      [8, L.SZONE, 8],
    ])
      for (let sequence = 0; sequence < count; sequence += 1) {
        const bit = half * 16 + from + sequence;
        if (((mask >>> bit) & 1) === 1) continue;
        const place = placeOf(seat, location, sequence);
        // Both seats' numbers for one shared zone are one place on the board.
        const key =
          place.zone === "emz"
            ? `emz${place.slot}`
            : `${place.zone}${seat}${place.slot}`;
        if (seen.has(key)) continue;
        seen.add(key);
        zones.push({ player: seat, location, sequence, place });
      }
  return zones;
}
