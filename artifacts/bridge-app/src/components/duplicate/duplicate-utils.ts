import type { QueryClient } from "@tanstack/react-query";
import {
  getGetDuplicateStateQueryKey,
  getGetTournamentQueryKey,
  getGetTournamentsQueryKey,
} from "@workspace/api-client-react";
import type { DuplicateResult, DuplicateState, DuplicateHands } from "@workspace/api-client-react";
import { DECK, DIRECTIONS } from "@workspace/bridge-core";
import type { Direction } from "@workspace/bridge-core";

export const SUIT_SYMBOL: Record<string, string> = { C: "\u2663", D: "\u2666", H: "\u2665", S: "\u2660", NT: "BA" };
export const SUIT_TONE: Record<string, string> = {
  C: "text-green-400",
  D: "text-orange-400",
  H: "text-red-400",
  S: "text-blue-400",
  NT: "text-foreground",
};
export const DIR_LABEL: Record<Direction, string> = { N: "Północ", S: "Południe", E: "Wschód", W: "Zachód" };
export const VUL_LABEL: Record<string, string> = {
  none: "Wszyscy przed",
  ns: "NS po partii",
  ew: "EW po partii",
  both: "Wszyscy po partii",
};

export function apiErrorMessage(err: unknown, fallback: string): string {
  const e = err as { data?: { error?: string } | null; message?: string } | null;
  return e?.data?.error || fallback;
}

/** Invalidate every query that can show duplicate-derived data. */
export function invalidateDuplicate(qc: QueryClient, id: string) {
  qc.invalidateQueries({ queryKey: getGetDuplicateStateQueryKey(id) });
  qc.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
  qc.invalidateQueries({ queryKey: getGetTournamentsQueryKey() });
  qc.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/join/"),
  });
}

export function fmtImps(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  const r = Math.round(v * 100) / 100;
  if (r === 0) return "0";
  return (r > 0 ? "+" : "") + r.toFixed(Number.isInteger(r) ? 0 : 2);
}

export function fmtScore(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return v > 0 ? `+${v}` : String(v);
}

export function contractText(r: { level?: number | null; suit?: string | null; doubled?: string | null; declarer?: string | null }) {
  if (!r.level || !r.suit) return "";
  const dbl = r.doubled === "doubled" ? "X" : r.doubled === "redoubled" ? "XX" : "";
  return `${r.level}${SUIT_SYMBOL[r.suit] ?? r.suit}${dbl} ${r.declarer ?? ""}`.trim();
}

export function trickDiff(level: number, tricks: number): string {
  const d = tricks - level - 6;
  return d === 0 ? "=" : d > 0 ? `+${d}` : String(d);
}

export function resultSummary(r: Pick<DuplicateResult, "status" | "level" | "suit" | "doubled" | "declarer" | "tricks">) {
  if (r.status === "passed_out") return "Pas (4 pasy)";
  if (r.status === "interrupted") return "Przerwane";
  if (!r.level || r.tricks === null || r.tricks === undefined) return contractText(r);
  return `${contractText(r)} ${trickDiff(r.level, r.tricks)} (${r.tricks} lew)`;
}

export function auditSummary(d: Record<string, unknown> | null | undefined): string {
  if (!d || Object.keys(d).length === 0) return "brak";
  const status = d.status as string | undefined;
  if (status === "passed_out" || status === "interrupted" || status === "played") {
    const base = resultSummary({
      status: status as DuplicateResult["status"],
      level: (d.level as number) ?? null,
      suit: (d.suit as string) ?? null,
      doubled: (d.doubled as string) ?? null,
      declarer: (d.declarer as string) ?? null,
      tricks: (d.tricks as number) ?? null,
    });
    return typeof d.nsScore === "number" ? `${base}, NS ${fmtScore(d.nsScore)}` : base;
  }
  if (d.deleted) return "usunięty";
  return Object.entries(d)
    .filter(([, v]) => typeof v !== "object")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(", ");
}

/** Parse a free-form hand string ("CA C10 H2 ...") into card tokens. */
export function parseHand(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((c) => c.trim().toUpperCase().replace(/^([CDHS])T$/, "$110"))
    .filter(Boolean);
}

export function handIssues(hands: Record<Direction, string[]>): string[] {
  const issues: string[] = [];
  const seen = new Map<string, Direction>();
  for (const d of DIRECTIONS) {
    const cards = hands[d];
    if (cards.length !== 13) issues.push(`${DIR_LABEL[d]}: ${cards.length} kart zamiast 13`);
    for (const c of cards) {
      if (!DECK.includes(c)) issues.push(`${DIR_LABEL[d]}: nieznana karta "${c}"`);
      else if (seen.has(c)) issues.push(`Karta ${c} powtórzona (${seen.get(c)} i ${d})`);
      else seen.set(c, d);
    }
  }
  return issues;
}

const RANK_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"];
export function groupHand(cards: string[]): Record<"S" | "H" | "D" | "C", string[]> {
  const g = { S: [] as string[], H: [] as string[], D: [] as string[], C: [] as string[] };
  for (const c of cards) {
    const s = c[0] as keyof typeof g;
    if (g[s]) g[s].push(c.slice(1));
  }
  for (const k of Object.keys(g) as (keyof typeof g)[]) {
    g[k].sort((a, b) => RANK_ORDER.indexOf(a) - RANK_ORDER.indexOf(b));
  }
  return g;
}

export function handsToText(h?: DuplicateHands): Record<Direction, string> {
  return {
    N: h?.N.join(" ") ?? "",
    S: h?.S.join(" ") ?? "",
    E: h?.E.join(" ") ?? "",
    W: h?.W.join(" ") ?? "",
  };
}

// ── Snapshot export ───────────────────────────────────────────

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r;]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function download(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportJson(state: DuplicateState, names: Record<string, string>, title: string) {
  const snapshot = {
    exportedAt: new Date().toISOString(),
    tournament: title,
    provisional: state.provisional,
    names,
    state,
  };
  download(`turniej-${state.tournamentId}.json`, JSON.stringify(snapshot, null, 2), "application/json");
}

export function exportCsv(state: DuplicateState, name: (id: string) => string) {
  const rows: unknown[][] = [];
  if (state.standingsVisible && state.standings.length) {
    rows.push(["Klasyfikacja" + (state.provisional ? " (wstępna)" : "")]);
    rows.push(["Miejsce", "Gracz", "Suma IMP", "Średnia IMP", "Zagrane", "Ocenione", "IMP jako NS", "IMP jako EW", "Rozgrywał", "Ugrał", "Bronił", "Pasy"]);
    for (const s of state.standings) {
      rows.push([s.rank, s.name, s.totalImps, s.averageImps, s.played, s.evaluated, s.nsImps, s.ewImps, s.declared, s.made, s.defended, s.passed]);
    }
    rows.push([]);
  }
  rows.push(["Wyniki"]);
  rows.push(["Runda", "Rozdanie", "Stół", "N", "S", "E", "W", "Status", "Kontrakt", "Lewy", "Zapis NS", "Cross-IMP NS"]);
  for (const r of [...state.results].sort((a, b) => a.boardNumber - b.boardNumber || a.tableNumber - b.tableNumber)) {
    const seat = state.seats.find((s) => s.roundNumber === r.roundNumber && s.tableNumber === r.tableNumber);
    rows.push([
      r.roundNumber,
      r.boardNumber,
      r.tableNumber,
      seat ? name(seat.N) : "",
      seat ? name(seat.S) : "",
      seat ? name(seat.E) : "",
      seat ? name(seat.W) : "",
      r.status,
      contractText(r),
      r.tricks ?? "",
      r.nsScore,
      r.nsImps,
    ]);
  }
  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  download(`turniej-${state.tournamentId}.csv`, "\uFEFF" + body, "text/csv;charset=utf-8");
}

export interface PairStandingExportRow {
  rank: number;
  names: string;
  totalImps: number;
  averageImps: number | null;
  played: number;
  evaluated: number;
}

export function exportPairJson(state: DuplicateState, title: string, pairStandings: PairStandingExportRow[]) {
  download(`turniej-${state.tournamentId}-pary.json`, JSON.stringify({
    exportedAt: new Date().toISOString(),
    tournament: title,
    provisional: state.provisional,
    pairStandings,
    state,
  }, null, 2), "application/json");
}

export function exportPairCsv(state: DuplicateState, name: (id: string) => string, pairStandings: PairStandingExportRow[]) {
  const rows: unknown[][] = [];
  if (state.standingsVisible && pairStandings.length) {
    rows.push(["Klasyfikacja par" + (state.provisional ? " (wstępna)" : "")]);
    rows.push(["Miejsce", "Para", "Suma IMP", "Średnia IMP", "Zagrane", "Ocenione"]);
    for (const pair of pairStandings) {
      rows.push([pair.rank, pair.names, pair.totalImps, pair.averageImps, pair.played, pair.evaluated]);
    }
    rows.push([]);
  }
  rows.push(["Wyniki"]);
  rows.push(["Runda", "Rozdanie", "Stół", "N", "S", "E", "W", "Status", "Kontrakt", "Lewy", "Zapis NS", "Cross-IMP NS"]);
  for (const result of [...state.results].sort((a, b) => a.boardNumber - b.boardNumber || a.tableNumber - b.tableNumber)) {
    const seat = state.seats.find((s) => s.roundNumber === result.roundNumber && s.tableNumber === result.tableNumber);
    rows.push([
      result.roundNumber,
      result.boardNumber,
      result.tableNumber,
      seat ? name(seat.N) : "",
      seat ? name(seat.S) : "",
      seat ? name(seat.E) : "",
      seat ? name(seat.W) : "",
      result.status,
      contractText(result),
      result.tricks ?? "",
      result.nsScore,
      result.nsImps,
    ]);
  }
  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  download(`turniej-${state.tournamentId}-pary.csv`, "\uFEFF" + body, "text/csv;charset=utf-8");
}
