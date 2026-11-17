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
export const MIN_TABLES = 2;
export const MAX_TABLES = 8;
export function validateConfiguration(tables: number, rounds: number): string | null {
  if (!Number.isInteger(tables) || tables<MIN_TABLES || tables>MAX_TABLES) return `Liczba stołów musi być z zakresu ${MIN_TABLES}–${MAX_TABLES} (${MIN_TABLES*4}–${MAX_TABLES*4} graczy, po 4 na stół).`;
  const max=tables*4-1;
  if (!Number.isInteger(rounds) || rounds<1 || rounds>max) return `Dla ${tables*4} graczy wybierz od 1 do ${max} rund. W pełnych ${max} rundach każdy gra z każdym jako partner dokładnie raz.`;
  return null;
}

export function validatePairConfiguration(tables: number, rounds: number): string | null {
  const tableError = validateConfiguration(tables, 1);
  if (tableError) return tableError;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > tables) {
    return `Dla ${tables} stołów w ruchu Mitchella wybierz od 1 do ${tables} rund.`;
  }
  return null;
}

export interface MovementTable { tableNumber: number; /** indices into the shuffled roster: N,S,E,W */ seats: [number, number, number, number]; }
export interface MitchellTableMovement { tableNumber: number; ewSourceTable: number; }

/** Fixed NS pairs stay at home tables while EW pairs move one table each round. */
export function buildMitchellMovement(tables: number, rounds: number): MitchellTableMovement[][] {
  const error = validatePairConfiguration(tables, rounds);
  if (error) throw new Error(error);
  return Array.from({ length: rounds }, (_, roundIndex) =>
    Array.from({ length: tables }, (_, tableIndex) => ({
      tableNumber: tableIndex + 1,
      ewSourceTable: ((tableIndex - roundIndex + tables) % tables) + 1,
    })),
  );
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Individual movement for 4*tables players. Partnerships come from the circle
 * method (a 1-factorisation of all pairs), so nobody partners the same person
 * twice for up to 4*tables-1 rounds. Partnerships are then seated against each
 * other greedily with local search to spread opponents, and NS/EW is chosen to
 * balance directions. Two tables use the hand-verified WHIST_8 schedule.
 */
export function buildMovement(tables: number, rounds: number): MovementTable[][] {
  const error = validateConfiguration(tables, rounds);
  if (error) throw new Error(error);
  if (tables === 2) {
    return WHIST_8.slice(0, rounds).map((round, r) => round.map((original, i) => {
      const seat: number[] = r % 2 ? [original[2], original[3], original[0], original[1]] : [...original];
      if (Math.floor(r / 2) % 2) { [seat[0], seat[1]] = [seat[1], seat[0]]; [seat[2], seat[3]] = [seat[3], seat[2]]; }
      return { tableNumber: r % 2 ? 2 - i : i + 1, seats: seat as [number, number, number, number] };
    }));
  }
  const n = tables * 4, m = tables * 2;
  const opp = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const ns = new Array<number>(n).fill(0);
  const rng = mulberry32(n * 1000 + rounds);
  const result: MovementTable[][] = [];
  for (let r = 0; r < rounds; r++) {
    const pairs: Array<[number, number]> = [[n - 1, r]];
    for (let k = 1; k < n / 2; k++) pairs.push([(r + k) % (n - 1), (r - k + (n - 1)) % (n - 1)]);
    const cost = (p: [number, number], q: [number, number]) => { let c = 0; for (const a of p) for (const b of q) c += opp[a][b] ** 2; return c; };
    let best: number[] = [], bestCost = Infinity;
    for (let attempt = 0; attempt < 60; attempt++) {
      const order = Array.from({ length: m }, (_, i) => i);
      for (let i = m - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      let improved = true;
      while (improved) {
        improved = false;
        for (let i = 0; i < m; i += 2) for (let j = i + 2; j < m; j += 2) {
          const [a, b, c, d] = [order[i], order[i + 1], order[j], order[j + 1]];
          const cur = cost(pairs[a], pairs[b]) + cost(pairs[c], pairs[d]);
          const alt1 = cost(pairs[a], pairs[c]) + cost(pairs[b], pairs[d]);
          const alt2 = cost(pairs[a], pairs[d]) + cost(pairs[b], pairs[c]);
          if (alt1 < cur && alt1 <= alt2) { order[i + 1] = c; order[j] = b; improved = true; }
          else if (alt2 < cur) { order[i + 1] = d; order[j + 1] = b; improved = true; }
        }
      }
      let total = 0; for (let i = 0; i < m; i += 2) total += cost(pairs[order[i]], pairs[order[i + 1]]);
      if (total < bestCost) { bestCost = total; best = [...order]; }
    }
    const tableList: Array<[number, number, number, number]> = [];
    for (let i = 0; i < m; i += 2) {
      let p = pairs[best[i]], q = pairs[best[i + 1]];
      const loadP = ns[p[0]] + ns[p[1]], loadQ = ns[q[0]] + ns[q[1]];
      if (loadP > loadQ || (loadP === loadQ && rng() < 0.5)) [p, q] = [q, p];
      ns[p[0]]++; ns[p[1]]++;
      for (const a of p) for (const b of q) { opp[a][b]++; opp[b][a]++; }
      tableList.push([p[0], p[1], q[0], q[1]]);
    }
    for (let i = tableList.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [tableList[i], tableList[j]] = [tableList[j], tableList[i]]; }
    result.push(tableList.map((seats, i) => ({ tableNumber: i + 1, seats })));
  }
  return result;
}
