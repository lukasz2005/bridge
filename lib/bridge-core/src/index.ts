export type Suit = "C" | "D" | "H" | "S" | "NT";
export type Doubled = "none" | "doubled" | "redoubled";
export type Direction = "N" | "S" | "E" | "W";
export type Vulnerability = "none" | "ns" | "ew" | "both";
export const IMP_THRESHOLDS = [0,20,50,90,130,170,220,270,320,370,430,500,600,750,900,1100,1300,1500,1750,2000,2250,2500,3000,3500,4000] as const;

/** WBF Law 78B: signed IMPs for a DIFFERENCE between duplicate scores. */
export function differenceToImps(difference: number): number {
  if (!Number.isFinite(difference)) throw new Error("Nieprawidłowa różnica punktów");
  let imp = 0;
  for (let i=1; i<IMP_THRESHOLDS.length; i++) {
    if (Math.abs(difference) < IMP_THRESHOLDS[i]) break;
    imp = i;
  }
  return imp === 0 ? 0 : Math.sign(difference) * imp;
}

export function calculateBridgeScore(level: number, suit: Suit, doubled: Doubled, declarer: Direction, result: number, vulnerability: Vulnerability): number {
  if (!Number.isInteger(level) || level<1 || level>7 || !Number.isInteger(result) || result < -(level+6) || result>7-level) throw new Error("Nieprawidłowy kontrakt lub liczba lew");
  const ns = declarer === "N" || declarer === "S";
  const vul = vulnerability === "both" || (ns ? vulnerability === "ns" : vulnerability === "ew");
  let raw: number;
  if (result < 0) {
    const down = -result;
    let penalty = doubled === "none" ? down*(vul?100:50)
      : vul ? 200+300*(down-1) : 100+200*Math.min(2,down-1)+300*Math.max(0,down-3);
    if (doubled === "redoubled") penalty *= 2;
    raw = -penalty;
  } else {
    const multiplier = doubled === "none" ? 1 : doubled === "doubled" ? 2 : 4;
    const tricks = (suit==="C" || suit==="D" ? 20*level : suit==="NT" ? 40+30*(level-1) : 30*level)*multiplier;
    const game = tricks >= 100 ? (vul?500:300) : 50;
    const insult = doubled==="none" ? 0 : doubled==="doubled" ? 50 : 100;
    const slam = level===6 ? (vul?750:500) : level===7 ? (vul?1500:1000) : 0;
    const over = doubled==="none" ? (suit==="C" || suit==="D" ? 20 : 30) : (vul?200:100)*(doubled==="redoubled"?2:1);
    raw = tricks+game+insult+slam+result*over;
  }
  return ns ? raw : -raw;
}

export interface ComparableResult { id: string; boardId: string; status: string; nsScore: number | null }
/** Passed-out zero is a comparator, but its own players always receive 0 IMP (platform rule). */
export function crossImps(results: ComparableResult[]): Map<string, number | null> {
  const groups = new Map<string, ComparableResult[]>();
  for (const r of results) {
    if (r.status === "interrupted" || r.nsScore === null) continue;
    groups.set(r.boardId, [...(groups.get(r.boardId) ?? []), r]);
  }
  return new Map(results.map(r => {
    if (r.status === "passed_out") return [r.id, 0];
    const peers = (groups.get(r.boardId) ?? []).filter(p=>p.id!==r.id);
    if (r.status === "interrupted" || r.nsScore===null || !peers.length) return [r.id, null];
    return [r.id, peers.reduce((sum,p)=>sum+differenceToImps(r.nsScore!-p.nsScore!),0)/peers.length];
  }));
}

export const DIRECTIONS = ["N","S","E","W"] as const;
export const DECK = ["C","D","H","S"].flatMap(s=>["2","3","4","5","6","7","8","9","10","J","Q","K","A"].map(r=>s+r));
export function validateHands(hands: Record<Direction,string[]>): boolean {
  const cards = DIRECTIONS.flatMap(d=>hands[d] ?? []);
  return DIRECTIONS.every(d=>hands[d]?.length===13) && cards.length===52 && new Set(cards).size===52 && cards.every(c=>DECK.includes(c));
}

/**
 * Eight-player whist tournament: 7 rounds, each partnership once and each
 * opponent twice. Tuples are N,S,E,W. Verified combinatorially in tests.
 * This is an individual whist schedule, NOT the fixed-pair Mitchell.
 */
export const WHIST_8 = [
  [[0,1,2,3],[4,5,6,7]],
  [[0,2,4,6],[1,3,5,7]],
  [[0,3,4,7],[1,2,5,6]],
  [[0,4,1,5],[2,6,3,7]],
  [[0,5,2,7],[1,4,3,6]],
  [[0,6,3,5],[1,7,2,4]],
  [[0,7,1,6],[2,5,3,4]],
] as const;
export function validateConfiguration(tables: number, rounds: number): string | null {
  if (tables!==2) return "Ruch indywidualny Whist obsługuje obecnie dokładnie 2 stoły (8 graczy). Inne liczby stołów nie mają jeszcze zweryfikowanego schematu.";
  if (!Number.isInteger(rounds) || rounds<1 || rounds>7) return "Dla 8 graczy wybierz od 1 do 7 rund. W pełnych 7 rundach każdy gra z każdym jako partner dokładnie raz.";
  return null;
}
