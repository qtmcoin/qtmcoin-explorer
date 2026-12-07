// Emission schedule — mirrors `block_reward()` in qtmcoin/runtime/src/lib.rs.
// Keep these constants in sync with the runtime.

export const UNIT = 10n ** 12n; // 1 coin in smallest unit (TOKEN_DECIMALS = 12)
export const INITIAL_BLOCK_REWARD = 5n * UNIT;
export const HALVING_INTERVAL = 4_200_000;
export const TAIL_EMISSION = (3n * UNIT) / 10n;

export function blockReward(blockNumber: number): bigint {
  const epoch = Math.floor(blockNumber / HALVING_INTERVAL);
  const halved = epoch >= 32 ? 0n : INITIAL_BLOCK_REWARD >> BigInt(epoch);
  return halved > TAIL_EMISSION ? halved : TAIL_EMISSION;
}

/** Cumulative subsidy for blocks 1..=n (genesis carries no reward). */
export function cumulativeEmission(n: number): bigint {
  let total = 0n;
  let start = 1;
  while (start <= n) {
    const epoch = Math.floor(start / HALVING_INTERVAL);
    const epochEnd = Math.min(n, (epoch + 1) * HALVING_INTERVAL - 1);
    total += blockReward(start) * BigInt(epochEnd - start + 1);
    start = epochEnd + 1;
  }
  return total;
}

export function halvingEpoch(blockNumber: number): number {
  return Math.floor(blockNumber / HALVING_INTERVAL);
}

export function blocksUntilNextHalving(blockNumber: number): number {
  return HALVING_INTERVAL - (blockNumber % HALVING_INTERVAL);
}

/** Projected supply points, one per `stepBlocks`, up to `untilBlock`. */
export function emissionCurve(untilBlock: number, points = 120): { block: number; supply: bigint }[] {
  const step = Math.max(1, Math.floor(untilBlock / points));
  const out: { block: number; supply: bigint }[] = [];
  for (let b = 0; b <= untilBlock; b += step) out.push({ block: b, supply: cumulativeEmission(b) });
  return out;
}
