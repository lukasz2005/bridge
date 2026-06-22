export type Suit = "C" | "D" | "H" | "S" | "NT";

/**
 * Standard WBF IMP conversion table (Law 78A).
 * Thresholds: minimum score difference to reach each IMP level.
 * Bands: 0-10=0, 20-40=1, ..., 3000-3490=22, 3500-3990=23, 4000+=24
 */
const IMP_TABLE: ReadonlyArray<[number, number]> = [
  [0, 0], [20, 1], [50, 2], [90, 3], [130, 4], [170, 5],
  [220, 6], [270, 7], [320, 8], [370, 9], [430, 10],
  [500, 11], [600, 12], [750, 13], [900, 14], [1100, 15],
  [1300, 16], [1500, 17], [1750, 18], [2000, 19], [2250, 20],
  [2500, 21], [3000, 22], [3500, 23], [4000, 24],
];

/**
 * Convert an NS score to IMPs (from NS perspective).
 * Positive = NS wins, negative = EW wins.
 */
export function convertToImp(nsScore: number): number {
  const diff = Math.abs(nsScore);
  let imps = 0;
  for (const [threshold, value] of IMP_TABLE) {
    if (diff >= threshold) imps = value;
    else break;
  }
  return nsScore > 0 ? imps : nsScore < 0 ? -imps : 0;
}

/**
 * Calculate table IMPs by comparing NS score vs EW score at the same table.
 * IMPs are derived from the absolute score difference (WBF table).
 * Returns positive if NS wins, negative if EW wins, 0 if tied.
 *
 * In duplicate bridge ewScore = -nsScore, so the difference equals 2 * |nsScore|.
 * e.g. NS +420, EW -420 → diff = 840 → 13 IMPs for NS, -13 for EW.
 */
export function calculateTableImps(nsScore: number, ewScore: number): number {
  const diff = nsScore - ewScore;
  const imp = convertToImp(Math.abs(diff));
  return diff > 0 ? imp : diff < 0 ? -imp : 0;
}

export function impLabel(imp: number): string {
  if (imp > 0) return `+${imp} IMP`;
  if (imp < 0) return `${imp} IMP`;
  return "0 IMP";
}


export type Doubled = "none" | "doubled" | "redoubled";
export type Direction = "N" | "S" | "E" | "W";
export type Vulnerability = "none" | "ns" | "ew" | "both";

export function isVulnerable(declarer: Direction, vulnerability: Vulnerability): boolean {
  if (vulnerability === "both") return true;
  if (vulnerability === "none") return false;
  if (vulnerability === "ns") return declarer === "N" || declarer === "S";
  return declarer === "E" || declarer === "W";
}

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

    // Game is determined by the DOUBLED/REDOUBLED contract score
    const isGame = contractScore >= 100;

    // Game or partscore bonus
    let bonus = isGame ? (vul ? 500 : 300) : 50;

    // Slam bonuses are ADDITIVE on top of game bonus
    if (level === 7) {
      bonus += vul ? 1500 : 1000;
    } else if (level === 6) {
      bonus += vul ? 750 : 500;
    }

    // Insult bonus for doubles/redoubles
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

export function contractLabel(
  level: number,
  suit: Suit,
  doubled: Doubled,
  declarer: Direction,
): string {
  const suitSymbols: Record<Suit, string> = {
    C: "♣", D: "♦", H: "♥", S: "♠", NT: "BA",
  };
  const doublingLabel = doubled === "doubled" ? "X" : doubled === "redoubled" ? "XX" : "";
  return `${level}${suitSymbols[suit]}${doublingLabel} ${declarer}`;
}

export function nsScoreLabel(nsScore: number): string {
  if (nsScore > 0) return `NS +${nsScore}`;
  if (nsScore < 0) return `EW +${Math.abs(nsScore)}`;
  return "0";
}

// ─── Rubber bridge utilities ─────────────────────────────────────────────────

export interface RubberGameState {
  nsPartScore: number;
  ewPartScore: number;
  nsGames: number;
  ewGames: number;
  vulnerability: Vulnerability;
}

/**
 * Compute current rubber game state from ordered list of below-line scores (NS perspective).
 * Positive nsBelowLine = NS scored below the line; negative = EW scored below the line.
 */
export function computeRubberGameState(belowLineScores: number[]): RubberGameState {
  let nsPartScore = 0;
  let ewPartScore = 0;
  let nsGames = 0;
  let ewGames = 0;

  for (const below of belowLineScores) {
    if (below > 0) nsPartScore += below;
    else if (below < 0) ewPartScore += -below;

    if (nsPartScore >= 100) {
      nsGames++;
      nsPartScore = 0;
      ewPartScore = 0;
      if (nsGames === 2) { nsGames = 0; ewGames = 0; }
    } else if (ewPartScore >= 100) {
      ewGames++;
      nsPartScore = 0;
      ewPartScore = 0;
      if (ewGames === 2) { nsGames = 0; ewGames = 0; }
    }
  }

  let vulnerability: Vulnerability = "none";
  if (nsGames > 0 && ewGames > 0) vulnerability = "both";
  else if (nsGames > 0) vulnerability = "ns";
  else if (ewGames > 0) vulnerability = "ew";

  return { nsPartScore, ewPartScore, nsGames, ewGames, vulnerability };
}
