export type Suit = "C" | "D" | "H" | "S" | "NT";

/**
 * Standard WBF IMP conversion table (Law 78A).
 */
const IMP_TABLE: ReadonlyArray<[number, number]> = [
  [0, 0], [20, 1], [50, 2], [90, 3], [130, 4], [170, 5],
  [220, 6], [270, 7], [320, 8], [370, 9], [430, 10],
  [500, 11], [600, 12], [750, 13], [900, 14], [1100, 15],
  [1300, 16], [1500, 17], [1750, 18], [2000, 19], [2250, 20],
  [2500, 21], [3000, 22], [3500, 23], [4000, 24],
];

/**
 * Convert a raw point difference to IMPs (always positive).
 */
export function convertToImp(diff: number): number {
  const abs = Math.abs(diff);
  let imps = 0;
  for (const [threshold, value] of IMP_TABLE) {
    if (abs >= threshold) imps = value;
    else break;
  }
  return imps;
}

/**
 * Cross-IMP scoring for pairs tournaments (same board played at multiple tables).
 * Returns an array of IMP values (one per table) in the same order as nsScores.
 * Positive = NS perspective advantage, negative = EW perspective advantage.
 */
export function calculateCrossImps(nsScores: number[]): number[] {
  const n = nsScores.length;
  if (n <= 1) return nsScores.map(() => 0);

  return nsScores.map((score, i) => {
    let total = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const diff = score - nsScores[j];
      const imp = convertToImp(Math.abs(diff));
      total += diff > 0 ? imp : diff < 0 ? -imp : 0;
    }
    return total / (n - 1);
  });
}

/**
 * Table IMP: compare NS score vs EW score at the same table.
 * Since nsScore is stored from NS perspective, EW score = -nsScore.
 * Returns from NS perspective: positive = NS wins IMPs.
 */
export function calculateTableImps(nsScore: number): number {
  const imp = convertToImp(Math.abs(nsScore));
  return nsScore > 0 ? imp : nsScore < 0 ? -imp : 0;
}

export type Doubled = "none" | "doubled" | "redoubled";
export type Direction = "N" | "S" | "E" | "W";
export type Vulnerability = "none" | "ns" | "ew" | "both";

export function isVulnerable(declarer: Direction, vulnerability: Vulnerability): boolean {
  if (vulnerability === "both") return true;
  if (vulnerability === "none") return false;
  if (vulnerability === "ns") return declarer === "N" || declarer === "S";
  if (vulnerability === "ew") return declarer === "E" || declarer === "W";
  return false;
}

/**
 * Calculate bridge score from NS perspective (duplicate scoring).
 * result: 0 = made exactly, +n = overtricks, -n = undertricks
 * Returns positive if NS gains points, negative if EW gains points.
 */
export function calculateBridgeScore(
  level: number,
  suit: Suit,
  doubled: Doubled,
  declarer: Direction,
  result: number,
  vulnerability: Vulnerability,
): number {
  const vul = isVulnerable(declarer, vulnerability);
  const nsIsDeclarer = declarer === "N" || declarer === "S";
  const made = result >= 0;

  let rawScore: number;

  if (made) {
    const undoubledTrickScore =
      suit === "C" || suit === "D"
        ? level * 20
        : suit === "H" || suit === "S"
        ? level * 30
        : 40 + (level - 1) * 30;

    let contractScore = undoubledTrickScore;
    if (doubled === "doubled") contractScore *= 2;
    if (doubled === "redoubled") contractScore *= 4;

    const isGame = contractScore >= 100;

    let bonus = isGame ? (vul ? 500 : 300) : 50;

    if (level === 7) {
      bonus += vul ? 1500 : 1000;
    } else if (level === 6) {
      bonus += vul ? 750 : 500;
    }

    if (doubled === "doubled") bonus += 50;
    if (doubled === "redoubled") bonus += 100;

    let overtrickScore = 0;
    if (result > 0) {
      if (doubled === "none") {
        const overtrickValue = suit === "C" || suit === "D" ? 20 : 30;
        overtrickScore = result * overtrickValue;
      } else if (doubled === "doubled") {
        overtrickScore = result * (vul ? 200 : 100);
      } else {
        overtrickScore = result * (vul ? 400 : 200);
      }
    }

    rawScore = contractScore + bonus + overtrickScore;
  } else {
    const undertricks = Math.abs(result);

    if (doubled === "none") {
      rawScore = -(undertricks * (vul ? 100 : 50));
    } else if (doubled === "doubled") {
      let penalty: number;
      if (vul) {
        penalty = 200 + Math.max(0, undertricks - 1) * 300;
      } else {
        if (undertricks === 1) penalty = 100;
        else if (undertricks <= 3) penalty = 100 + (undertricks - 1) * 200;
        else penalty = 100 + 2 * 200 + (undertricks - 3) * 300;
      }
      rawScore = -penalty;
    } else {
      let penalty: number;
      if (vul) {
        penalty = 400 + Math.max(0, undertricks - 1) * 600;
      } else {
        if (undertricks === 1) penalty = 200;
        else if (undertricks <= 3) penalty = 200 + (undertricks - 1) * 400;
        else penalty = 200 + 2 * 400 + (undertricks - 3) * 600;
      }
      rawScore = -penalty;
    }
  }

  return nsIsDeclarer ? rawScore : -rawScore;
}

// ─── Rubber bridge scoring ────────────────────────────────────────────────────

/**
 * Rubber bridge score per board from NS perspective.
 * Returns { belowLine, aboveLine, total } where:
 *   belowLine: trick score counting toward game (positive = NS, negative = EW)
 *   aboveLine: overtricks, penalties, slam bonuses, insult (positive = NS gains)
 *   total = belowLine + aboveLine
 *
 * Key differences from duplicate:
 *   - NO game bonus (300/500) — game is tracked cumulatively
 *   - NO partscore bonus (50)
 *   - Overtrick values same as duplicate
 *   - Slam bonuses same as duplicate
 *   - Penalties same as duplicate (above the line for opponents)
 */
export function calculateRubberBridgeScore(
  level: number,
  suit: Suit,
  doubled: Doubled,
  declarer: Direction,
  result: number,
  vulnerability: Vulnerability,
): { belowLine: number; aboveLine: number; total: number } {
  const vul = isVulnerable(declarer, vulnerability);
  const nsIsDeclarer = declarer === "N" || declarer === "S";
  const made = result >= 0;

  let rawBelow = 0;
  let rawAbove = 0;

  if (made) {
    const undoubledTrickScore =
      suit === "C" || suit === "D"
        ? level * 20
        : suit === "H" || suit === "S"
        ? level * 30
        : 40 + (level - 1) * 30;

    let contractScore = undoubledTrickScore;
    if (doubled === "doubled") contractScore *= 2;
    if (doubled === "redoubled") contractScore *= 4;

    rawBelow = contractScore;

    if (level === 7) {
      rawAbove += vul ? 1500 : 1000;
    } else if (level === 6) {
      rawAbove += vul ? 750 : 500;
    }

    if (doubled === "doubled") rawAbove += 50;
    if (doubled === "redoubled") rawAbove += 100;

    if (result > 0) {
      if (doubled === "none") {
        const val = suit === "C" || suit === "D" ? 20 : 30;
        rawAbove += result * val;
      } else if (doubled === "doubled") {
        rawAbove += result * (vul ? 200 : 100);
      } else {
        rawAbove += result * (vul ? 400 : 200);
      }
    }
  } else {
    const undertricks = Math.abs(result);

    if (doubled === "none") {
      rawAbove = -(undertricks * (vul ? 100 : 50));
    } else if (doubled === "doubled") {
      let penalty: number;
      if (vul) {
        penalty = 200 + Math.max(0, undertricks - 1) * 300;
      } else {
        if (undertricks === 1) penalty = 100;
        else if (undertricks <= 3) penalty = 100 + (undertricks - 1) * 200;
        else penalty = 100 + 2 * 200 + (undertricks - 3) * 300;
      }
      rawAbove = -penalty;
    } else {
      let penalty: number;
      if (vul) {
        penalty = 400 + Math.max(0, undertricks - 1) * 600;
      } else {
        if (undertricks === 1) penalty = 200;
        else if (undertricks <= 3) penalty = 200 + (undertricks - 1) * 400;
        else penalty = 200 + 2 * 400 + (undertricks - 3) * 600;
      }
      rawAbove = -penalty;
    }
  }

  const belowLine = nsIsDeclarer ? rawBelow : -rawBelow;
  const aboveLine = nsIsDeclarer ? rawAbove : -rawAbove;

  return { belowLine, aboveLine, total: belowLine + aboveLine };
}

export interface RubberGameState {
  nsPartScore: number;
  ewPartScore: number;
  nsGames: number;
  ewGames: number;
  vulnerability: Vulnerability;
  completedRubbers: number;
}

/**
 * Compute current rubber game state from an ordered list of board below-line scores (NS perspective).
 * nsBelowLine: positive = NS scored below the line, negative = EW scored below the line.
 */
export function computeRubberGameState(
  belowLineScores: number[],
): RubberGameState {
  let nsPartScore = 0;
  let ewPartScore = 0;
  let nsGames = 0;
  let ewGames = 0;
  let completedRubbers = 0;

  for (const below of belowLineScores) {
    if (below > 0) {
      nsPartScore += below;
    } else if (below < 0) {
      ewPartScore += -below;
    }

    if (nsPartScore >= 100) {
      nsGames++;
      nsPartScore = 0;
      ewPartScore = 0;
    } else if (ewPartScore >= 100) {
      ewGames++;
      nsPartScore = 0;
      ewPartScore = 0;
    }

    if (nsGames === 2 || ewGames === 2) {
      completedRubbers++;
      nsGames = 0;
      ewGames = 0;
    }
  }

  let vulnerability: Vulnerability = "none";
  if (nsGames > 0 && ewGames > 0) vulnerability = "both";
  else if (nsGames > 0) vulnerability = "ns";
  else if (ewGames > 0) vulnerability = "ew";

  return { nsPartScore, ewPartScore, nsGames, ewGames, vulnerability, completedRubbers };
}

/**
 * Compute total rubber bonus from completed rubbers and remaining in-progress rubber.
 * Returns bonus from NS perspective (positive = NS gains bonus).
 */
export function computeRubberStandings(
  boards: Array<{ nsBelowLine: number; nsScore: number }>,
): { nsTotal: number; ewTotal: number } {
  let nsTotal = boards.reduce((sum, b) => sum + b.nsScore, 0);
  let ewTotal = -nsTotal;

  let nsPartScore = 0;
  let ewPartScore = 0;
  let nsGames = 0;
  let ewGames = 0;

  for (const board of boards) {
    const below = board.nsBelowLine;
    if (below > 0) nsPartScore += below;
    else if (below < 0) ewPartScore += -below;

    if (nsPartScore >= 100) {
      nsGames++;
      nsPartScore = 0;
      ewPartScore = 0;
    } else if (ewPartScore >= 100) {
      ewGames++;
      nsPartScore = 0;
      ewPartScore = 0;
    }

    if (nsGames === 2 || ewGames === 2) {
      const winner = nsGames === 2 ? "ns" : "ew";
      const loserGames = winner === "ns" ? ewGames : nsGames;
      const bonus = loserGames === 0 ? 700 : 500;
      if (winner === "ns") {
        nsTotal += bonus;
        ewTotal -= bonus;
      } else {
        ewTotal += bonus;
        nsTotal -= bonus;
      }
      nsGames = 0;
      ewGames = 0;
      nsPartScore = 0;
      ewPartScore = 0;
    }
  }

  return { nsTotal, ewTotal };
}
