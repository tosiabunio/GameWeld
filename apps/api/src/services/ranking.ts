import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { badRequest, conflict } from '../errors.ts';

/** Caller holds the project or board lock and supplies the lane in rank, id order. */
export async function rankForMove(
  rows: { id: string; rank: string }[],
  movingId: string | null,
  afterId: string | null | undefined,
  beforeId: string | null | undefined,
  repair: (id: string, rank: string) => Promise<unknown>,
): Promise<string> {
  if (movingId && (movingId === afterId || movingId === beforeId))
    throw badRequest('Cannot place an entry next to itself.');
  const lane = rows.filter((row) => row.id !== movingId);
  const after = afterId ? lane.findIndex((row) => row.id === afterId) : -1;
  const before = beforeId ? lane.findIndex((row) => row.id === beforeId) : -1;
  if (
    (afterId && after < 0) ||
    (beforeId && before < 0) ||
    (afterId && beforeId && after + 1 !== before)
  )
    throw conflict('Those entries are no longer adjacent. Reload and try again.');

  // Repair old collisions and ranks reused while an item was closed, preserving tie order.
  for (let first = 0; first < lane.length;) {
    let next = first + 1;
    while (next < lane.length && lane[next]!.rank === lane[first]!.rank) next++;
    if (next > first + 1) {
      const keys = generateNKeysBetween(
        lane[first]!.rank,
        lane[next]?.rank ?? null,
        next - first - 1,
      );
      for (const [i, rank] of keys.entries()) {
        const row = lane[first + 1 + i]!;
        await repair(row.id, rank);
        row.rank = rank;
      }
    }
    first = next;
  }
  // With only one bound, use the actual start or end after concurrent moves.
  const index = beforeId ? (afterId ? before : 0) : lane.length;
  return generateKeyBetween(lane[index - 1]?.rank ?? null, lane[index]?.rank ?? null);
}
