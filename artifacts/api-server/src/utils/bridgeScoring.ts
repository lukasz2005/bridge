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
 * Cross-IMP scoring for pairs tournaments.
 *
 * For each board played at multiple tables in the same round, each table's NS
 * score is compared against every other table's NS score (Cross-IMP).
 * The result is the average of all pairwise IMP comparisons.
 *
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
 * Legacy: compare NS score vs EW score at the same table (used in team matches).
 * For pairs tournaments use calculateCrossImps instead.
 */
export function calculateTableImps(nsScore: number, ewScore: number): number {
  const diff = nsScore - ewScore;
  const imp = convertToImp(Math.abs(diff));
  return diff > 0 ? imp : diff < 0 ? -imp : 0;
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
 * Calculate bridge score from NS perspective.
 * result: 0 = made exactly, +n = overtricks, -n = undertricks
 * Returns positive if NS gains points, negative if EW gains points.
 *
 * Scoring per Laws of Duplicate Bridge (WBF):
 * - Trick points: C/D = 20/trick, H/S = 30/trick, NT = 40+30*(level-1)
 * - Doubled/redoubled trick points multiplied 2x/4x
 * - Game bonus (contract trick score >= 100): 300 non-vul / 500 vul
 * - Partscore bonus: 50
 * - Small slam: +500 non-vul / +750 vul (additive)
 * - Grand slam: +1000 non-vul / +1500 vul (additive)
 * - Insult: +50 doubled / +100 redoubled
 * - Undertricks undoubled: 50/100 (non-vul/vul) each
 * - Undertricks doubled non-vul: 100, 200, 200, 300, 300, ...
 * - Undertricks doubled vul: 200, 300, 300, ...
 * - Redoubled: same as doubled but ×2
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
