import { useMemo, useState } from "react";
import type { DuplicateState } from "@workspace/api-client-react";
import { EyeOff, FileJson, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { contractText, exportCsv, exportJson, exportPairCsv, exportPairJson, fmtImps, fmtScore, resultSummary } from "./duplicate-utils";

type View = "total" | "ns" | "ew";
type Sort = "rank" | "average" | "played";

export function DuplicateStandings({ state, name, names, title, format }: {
  state: DuplicateState;
  name: (id: string) => string;
  names: Record<string, string>;
  title: string;
  format: string;
}) {
  const isPairs = format === "pairs";
  const [view, setView] = useState<View>("total");
  const [sort, setSort] = useState<Sort>("rank");

  const rows = useMemo(() => {
    const r = [...state.standings];
    if (sort === "average") r.sort((a, b) => (b.averageImps ?? -999) - (a.averageImps ?? -999));
    else if (sort === "played") r.sort((a, b) => b.played - a.played);
    else r.sort((a, b) => a.rank - b.rank);
    return r;
  }, [state.standings, sort]);

  const pairRows = useMemo(() => {
    const playerStats = new Map(state.standings.map((entry) => [entry.playerId, entry]));
    const seen = new Set<string>();
    const pairs: Array<{
      key: string;
      names: string;
      totalImps: number;
      averageImps: number | null;
      played: number;
      evaluated: number;
    }> = [];
    for (const seat of state.seats.filter((item) => item.roundNumber === 1)) {
      for (const players of [[seat.N, seat.S], [seat.E, seat.W]] as const) {
        const key = [...players].sort().join(":");
        if (seen.has(key)) continue;
        seen.add(key);
        const stats = players.map((playerId) => playerStats.get(playerId)).filter((entry) => entry !== undefined);
        if (stats.length !== 2) continue;
        const totalImps = stats.reduce((sum, entry) => sum + entry.totalImps, 0) / 2;
        const evaluated = Math.min(...stats.map((entry) => entry.evaluated));
        pairs.push({
          key,
          names: stats.map((entry) => entry.name).join(" — "),
          totalImps,
          averageImps: evaluated ? totalImps / evaluated : null,
          played: Math.min(...stats.map((entry) => entry.played)),
          evaluated,
        });
      }
    }
    const byRank = [...pairs].sort((a, b) => b.totalImps - a.totalImps);
    const rankByKey = new Map<string, number>();
    let rank = 0;
    byRank.forEach((entry, index) => {
      if (index === 0 || Math.abs(entry.totalImps - byRank[index - 1].totalImps) >= 1e-9) rank = index + 1;
      rankByKey.set(entry.key, rank);
    });
    pairs.sort((a, b) => sort === "average"
      ? (b.averageImps ?? -999) - (a.averageImps ?? -999)
      : sort === "played" ? b.played - a.played : b.totalImps - a.totalImps);
    return pairs.map((entry) => ({ ...entry, rank: rankByKey.get(entry.key) ?? 0 }));
  }, [state.seats, state.standings, sort]);

  const boards = useMemo(() => [...state.boards].sort((a, b) => a.boardNumber - b.boardNumber), [state.boards]);

  const tab = (on: boolean) => `px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${on ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground"}`;

  return (
    <div className="space-y-8">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <h3 className="text-xl font-display font-bold">{isPairs ? "Klasyfikacja par" : "Klasyfikacja indywidualna"}</h3>
            <p className="text-xs text-muted-foreground mt-1">
              {isPairs ? "Partnerzy pozostają razem przez cały turniej; wynik pary jest liczony raz, nie podwójnie." : "Każdy gracz zmienia partnera i kierunek. Kolumny NS/EW pokazują, skąd wziął się wynik."}
              {state.provisional && <span className="ml-1 text-yellow-300">Wyniki wstępne — mogą się zmienić.</span>}
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => isPairs ? exportPairCsv(state, name, pairRows) : exportCsv(state, name)} data-testid="button-export-csv"><FileSpreadsheet className="h-4 w-4 mr-1.5" />CSV</Button>
            <Button size="sm" variant="outline" onClick={() => isPairs ? exportPairJson(state, title, pairRows) : exportJson(state, names, title)} data-testid="button-export-json"><FileJson className="h-4 w-4 mr-1.5" />JSON</Button>
          </div>
        </div>

        {!state.standingsVisible ? (
          <div className="glass-panel rounded-2xl p-8 text-center">
            <EyeOff className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
            <p className="font-semibold">Klasyfikacja ujawni się po zakończeniu turnieju</p>
            <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">Wyniki innych stołów mogłyby zdradzić rozdania, które jeszcze przed Tobą. Organizator widzi je na bieżąco.</p>
          </div>
        ) : (isPairs ? pairRows.length === 0 : rows.length === 0) ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-muted-foreground text-sm">Brak wyników do sklasyfikowania.</div>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 mb-3">
              {!isPairs && (
                <div className="flex gap-1 p-1 bg-secondary/30 rounded-xl border border-white/5">
                  <button className={tab(view === "total")} onClick={() => setView("total")}>Łącznie</button>
                  <button className={tab(view === "ns")} onClick={() => setView("ns")}>Jako NS</button>
                  <button className={tab(view === "ew")} onClick={() => setView("ew")}>Jako EW</button>
                </div>
              )}
              <div className="flex gap-1 p-1 bg-secondary/30 rounded-xl border border-white/5">
                <button className={tab(sort === "rank")} onClick={() => setSort("rank")}>Miejsce</button>
                <button className={tab(sort === "average")} onClick={() => setSort("average")}>Średnia</button>
                <button className={tab(sort === "played")} onClick={() => setSort("played")}>Zagrane</button>
              </div>
            </div>
            <div className="glass-panel rounded-2xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[11px] uppercase tracking-wider text-muted-foreground bg-secondary/40">
                  <tr>
                    <th className="px-3 py-2 text-left">#</th>
                    <th className="px-3 py-2 text-left">{isPairs ? "Para" : "Gracz"}</th>
                    <th className="px-3 py-2 text-right">{isPairs || view === "total" ? "Suma IMP" : view === "ns" ? "IMP NS" : "IMP EW"}</th>
                    <th className="px-3 py-2 text-right">Średnia</th>
                    <th className="px-3 py-2 text-right">Zagrane</th>
                    <th className="px-3 py-2 text-right">Ocenione</th>
                    {!isPairs && <th className="px-3 py-2 text-right hidden sm:table-cell">NS / EW</th>}
                  </tr>
                </thead>
                <tbody>
                  {isPairs ? pairRows.map((s) => (
                    <tr key={s.key} className="border-t border-white/5" data-testid={`row-pair-standing-${s.key}`}>
                      <td className="px-3 py-2 font-mono text-muted-foreground">{s.rank}</td>
                      <td className="px-3 py-2 font-medium">{s.names}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${s.totalImps > 0 ? "text-green-400" : s.totalImps < 0 ? "text-orange-400" : ""}`}>{fmtImps(s.totalImps)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtImps(s.averageImps)}</td>
                      <td className="px-3 py-2 text-right font-mono">{s.played}</td>
                      <td className="px-3 py-2 text-right font-mono">{s.evaluated}</td>
                    </tr>
                  )) : rows.map((s) => {
                    const val = view === "total" ? s.totalImps : view === "ns" ? s.nsImps : s.ewImps;
                    const ev = view === "total" ? s.evaluated : view === "ns" ? s.nsEvaluated : s.ewEvaluated;
                    const mine = state.myPlayerIds.includes(s.playerId);
                    return (
                      <tr key={s.playerId} className={`border-t border-white/5 ${mine ? "bg-primary/10" : ""}`} data-testid={`row-standing-${s.playerId}`}>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{s.rank}</td>
                        <td className="px-3 py-2 font-medium">{s.name}{mine && <span className="text-xs text-primary ml-1.5">ty</span>}</td>
                        <td className={`px-3 py-2 text-right font-mono font-bold ${val > 0 ? "text-green-400" : val < 0 ? "text-orange-400" : ""}`}>{fmtImps(val)}</td>
                        <td className="px-3 py-2 text-right font-mono">{view === "total" ? fmtImps(s.averageImps) : ev ? fmtImps(val / ev) : "—"}</td>
                        <td className="px-3 py-2 text-right font-mono">{s.played}</td>
                        <td className="px-3 py-2 text-right font-mono">{ev}</td>
                        <td className="px-3 py-2 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">{s.nsEvaluated} / {s.ewEvaluated}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {state.standingsVisible && !isPairs && rows.length > 0 && (
        <section>
          <h3 className="text-xl font-display font-bold mb-1">Statystyki graczy</h3>
          <p className="text-xs text-muted-foreground mb-4">Proste liczniki z zapisanych wyników — bez interpretacji.</p>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {rows.map((s) => (
              <div key={s.playerId} className="glass-panel rounded-xl p-4">
                <div className="font-semibold mb-2 truncate">{s.name}</div>
                <dl className="grid grid-cols-2 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Rozgrywał</dt><dd className="text-right font-mono">{s.declared}</dd>
                  <dt className="text-muted-foreground">Ugrał</dt><dd className="text-right font-mono">{s.made}{s.declared ? <span className="text-muted-foreground"> ({Math.round((s.made / s.declared) * 1000) / 10}%)</span> : null}</dd>
                  <dt className="text-muted-foreground">Bronił</dt><dd className="text-right font-mono">{s.defended}</dd>
                  <dt className="text-muted-foreground">4 pasy</dt><dd className="text-right font-mono">{s.passed}</dd>
                </dl>
              </div>
            ))}
          </div>
        </section>
      )}

      {state.results.length > 0 && (
        <section>
          <h3 className="text-xl font-display font-bold mb-4">Przebieg rozdań</h3>
          <div className="space-y-3">
            {boards.map((b) => {
              const rs = state.results.filter((r) => r.boardId === b.id).sort((x, y) => x.tableNumber - y.tableNumber);
              if (!rs.length) return null;
              return (
                <div key={b.id} className="glass-panel rounded-xl overflow-hidden">
                  <div className="px-4 py-2 bg-secondary/40 text-xs flex gap-3">
                    <span className="font-mono font-bold text-primary">#{b.boardNumber}</span>
                    <span className="text-muted-foreground">runda {b.roundNumber}</span>
                  </div>
                  {rs.map((r) => {
                    const seat = state.seats.find((s) => s.roundNumber === r.roundNumber && s.tableNumber === r.tableNumber);
                    return (
                      <div key={r.id} className="px-4 py-2 border-t border-white/5 grid grid-cols-2 sm:grid-cols-[60px_1fr_1fr_90px_110px] gap-2 text-xs items-center">
                        <span className="text-muted-foreground">Stół {r.tableNumber}</span>
                        <span className="truncate">{seat ? `${name(seat.N)} – ${name(seat.S)} / ${name(seat.E)} – ${name(seat.W)}` : ""}</span>
                        <span className="font-mono" title={contractText(r)}>{resultSummary(r)}</span>
                        <span className="font-mono text-right">NS {fmtScore(r.nsScore)}</span>
                        <span className="font-mono text-right">{r.status === "interrupted" ? "nie liczone" : r.nsImps === null ? "czeka" : `${fmtImps(r.nsImps)} IMP`}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
