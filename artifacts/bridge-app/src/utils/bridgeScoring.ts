export type Suit = "C" | "D" | "H" | "S" | "NT";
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
