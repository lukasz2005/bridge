import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetDuplicateState,
  useGetTournament,
  usePrepareDuplicateBoards,
  useUpdateTournamentStatus,
  getGetTournamentQueryKey,
  getGetDuplicateStateQueryKey,
} from "@workspace/api-client-react";
import type { TournamentPlayer, DuplicateAudit, DuplicateBoard, DuplicateSeat, DuplicateState } from "@workspace/api-client-react";
import { CheckCircle2, Clock, Layers, Lock, Pencil, Play, RefreshCw, Scale, Square, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { BoardEditor } from "./board-editor";
import { RosterPanel } from "./roster-panel";
import { HandDiagram } from "./hand-diagram";
import { ResultEntry } from "./result-entry";
import { DuplicateStandings } from "./duplicate-standings";
import { VUL_LABEL, apiErrorMessage, auditSummary, invalidateDuplicate } from "./duplicate-utils";

type Tab = "play" | "boards" | "standings" | "history" | "rules";

export function DuplicateTournamentPanel({ tournamentId, players }: { tournamentId: string; players?: TournamentPlayer[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: state, isLoading, isError, error, refetch, isFetching } = useGetDuplicateState(tournamentId, { query: { refetchInterval: 5000, queryKey: getGetDuplicateStateQueryKey(tournamentId) } });
  const { data: tournament } = useGetTournament(tournamentId, { query: { retry: false, queryKey: getGetTournamentQueryKey(tournamentId) } });
  const prepare = usePrepareDuplicateBoards();
  const status = useUpdateTournamentStatus();
  const [tab, setTab] = useState<Tab>("play");
  const [editing, setEditing] = useState<DuplicateBoard | null>(null);
  const [viewRound, setViewRound] = useState<number | null>(null);

  const names = useMemo(() => {
    const m: Record<string, string> = {};
    for (const tp of players ?? []) if (tp.player?.fullName) m[tp.playerId] = tp.player.fullName;
    for (const tp of tournament?.players ?? []) if (tp.player?.fullName) m[tp.playerId] = tp.player.fullName;
    for (const s of state?.standings ?? []) m[s.playerId] = s.name;
    return m;
  }, [players, tournament?.players, state?.standings]);
  const name = (id: string) => names[id] ?? `Gracz ${id.slice(0, 4)}`;

  if (isLoading) {
    return (
      <div className="space-y-4" data-testid="duplicate-loading">
        <div className="h-36 rounded-3xl bg-secondary/20 animate-pulse" />
        <div className="h-64 rounded-2xl bg-secondary/10 animate-pulse" />
      </div>
    );
  }
  if (isError || !state) {
    return (
      <div className="glass-panel rounded-3xl p-10 text-center">
        <p className="font-semibold mb-1">Nie udało się wczytać turnieju</p>
        <p className="text-sm text-muted-foreground mb-5">{apiErrorMessage(error, "Sprawdź połączenie i spróbuj ponownie.")}</p>
        <Button variant="outline" onClick={() => refetch()} data-testid="button-retry">Spróbuj ponownie</Button>
      </div>
    );
  }

  const s: DuplicateState = state;
  const isDraft = s.status === "draft";
  const isActive = s.status === "active";
  const isFinished = s.status === "finished";
  const round = viewRound ?? (isFinished ? 1 : s.currentRound || 1);
  const roundBoards = s.boards.filter((b) => b.roundNumber === round).sort((a, b) => a.boardNumber - b.boardNumber);
  const roundSeats = s.seats.filter((x) => x.roundNumber === round).sort((a, b) => a.tableNumber - b.tableNumber);
  const isMine = (seat: DuplicateSeat) => [seat.N, seat.S, seat.E, seat.W].some((p) => s.myPlayerIds.includes(p));
  const mySeat = s.seats.find((x) => x.roundNumber === s.currentRound && isMine(x));
  const readyCount = s.seats.filter((x) => x.roundNumber === s.currentRound && x.ready).length;
  const tablesThisRound = s.seats.filter((x) => x.roundNumber === s.currentRound).length;
  const boardsComplete = s.boards.length > 0 && s.boards.every((b) => !!b.hands);
  const rosterComplete = !!tournament
    && tournament.players.length === tournament.tableCount * 4
    && (tournament.format !== "pairs" || Array.from({ length: tournament.tableCount * 2 }, (_, i) => ({
      tableNumber: Math.floor(i / 2) + 1,
      side: i % 2 === 0 ? "NS" : "EW",
    })).every((pair) => tournament.players.filter((p) => p.tableNumber === pair.tableNumber && p.side === pair.side).length === 2));
  const boardsReady = s.boards.length === s.roundCount * s.dealsPerRound && boardsComplete;

  const handlePrepare = () =>
    prepare.mutate(
      { id: tournamentId },
      {
        onSuccess: () => { invalidateDuplicate(qc, tournamentId); toast({ title: "Rozdania przygotowane" }); setTab("boards"); },
        onError: (e) => toast({ title: apiErrorMessage(e, "Nie udało się przygotować rozdań"), variant: "destructive" }),
      },
    );

  const handleStatus = (action: "start" | "finish") => {
    if (action === "start" && !confirm("Rozpocząć turniej? Rozdania i rozstawienie zostaną zablokowane.")) return;
    if (action === "finish") {
      const early = !(s.currentRound >= s.roundCount && s.allReady);
      const msg = early
        ? "Nie wszystkie rundy są rozegrane. Zakończyć turniej przedwcześnie? Brakujące rozdania nie zostaną policzone, a wyniki staną się nieodwracalne."
        : "Zakończyć turniej? Po zakończeniu wyników nie można już poprawiać.";
      if (!confirm(msg)) return;
    }
    status.mutate(
      { id: tournamentId, data: { action } },
      {
        onSuccess: () => { invalidateDuplicate(qc, tournamentId); toast({ title: action === "start" ? "Turniej rozpoczęty" : "Turniej zakończony" }); },
        onError: (e) => toast({ title: apiErrorMessage(e, "Operacja nie powiodła się"), variant: "destructive" }),
      },
    );
  };

  const tabBtn = (key: Tab, label: string) => (
    <button
      key={key}
      onClick={() => setTab(key)}
      className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === key ? "bg-primary text-white shadow-lg shadow-primary/20" : "text-muted-foreground hover:text-foreground"}`}
      data-testid={`tab-${key}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div>
            <div className="flex items-center gap-3 flex-wrap mb-3">
              <h1 className="text-3xl sm:text-4xl font-display font-bold" data-testid="text-tournament-name">{tournament?.name ?? "Turniej indywidualny"}</h1>
              {isDraft && <Badge variant="secondary">Szkic</Badge>}
              {isActive && <Badge variant="success">Aktywny</Badge>}
              {isFinished && <Badge variant="outline"><Lock className="h-3 w-3 mr-1 inline" />Zakończony</Badge>}
              {s.provisional && !isDraft && <Badge variant="warning">Wyniki wstępne</Badge>}
            </div>
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                {tournament?.format === "pairs" ? "Pary · Cross-IMP · Mitchell" : "Indywidualny · Cross-IMP · Whist"}
              </span>
              <span className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">{tournament?.tableCount ?? 2} stoły · {s.roundCount} rund · {s.dealsPerRound} rozd./rundę</span>
              {tournament?.joinCode && <span className="bg-primary/10 border border-primary/20 rounded-lg px-3 py-1.5 font-mono text-primary">{tournament.joinCode}</span>}
            </div>
          </div>
          <div className="flex flex-col items-start lg:items-end gap-3">
            {isActive && (
              <div className="bg-primary/10 border border-primary/20 rounded-xl px-5 py-3 min-w-[200px]" data-testid="status-round">
                <div className="text-xs uppercase tracking-wider text-primary/80">Runda</div>
                <div className="font-mono text-2xl font-bold text-primary">{s.currentRound} / {s.roundCount}</div>
                <div className="text-xs text-muted-foreground mt-1">Gotowe stoły: {readyCount}/{tablesThisRound}</div>
                <div className="flex gap-1 mt-2">
                  {Array.from({ length: s.roundCount }, (_, i) => (
                    <span key={i} className={`h-1.5 flex-1 rounded-full ${i + 1 < s.currentRound ? "bg-primary" : i + 1 === s.currentRound ? "bg-primary/50" : "bg-secondary"}`} />
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2 flex-wrap">
              <Button variant="ghost" size="icon" onClick={() => refetch()} isLoading={isFetching} title="Odśwież" data-testid="button-refresh"><RefreshCw className="h-4 w-4" /></Button>
              {s.isOrganizer && isDraft && s.boards.length === 0 && (
                <Button size="sm" variant="outline" onClick={handlePrepare} isLoading={prepare.isPending} data-testid="button-prepare-boards"><Layers className="h-4 w-4 mr-2" />Przygotuj rozdania</Button>
              )}
              {s.isOrganizer && isDraft && (
                <Button size="sm" onClick={() => handleStatus("start")} isLoading={status.isPending} disabled={!rosterComplete || !boardsReady} data-testid="button-start"><Play className="h-4 w-4 mr-2" />Rozpocznij</Button>
              )}
              {s.isOrganizer && isActive && (
                <Button size="sm" variant="danger" onClick={() => handleStatus("finish")} isLoading={status.isPending} data-testid="button-finish">
                  <Square className="h-4 w-4 mr-2" />{s.currentRound >= s.roundCount && s.allReady ? "Zakończ turniej" : "Zakończ wcześniej"}
                </Button>
              )}
            </div>
          </div>
        </div>
        {isActive && s.currentRound >= s.roundCount && s.allReady && s.isOrganizer && (
          <p className="mt-5 text-sm bg-green-500/10 border border-green-500/20 text-green-300 rounded-xl px-4 py-2.5">Ostatnia runda zamknięta. Zakończ turniej, aby utrwalić wyniki i odsłonić rozdania.</p>
        )}
        {mySeat && isActive && (
          <p className="mt-5 text-sm bg-primary/10 border border-primary/20 rounded-xl px-4 py-2.5 flex items-center gap-2" data-testid="text-my-seat">
            <UserCheck className="h-4 w-4 text-primary" />
            Runda {s.currentRound}: stół {mySeat.tableNumber}, siedzisz na <b>{(["N", "S", "E", "W"] as const).find((d) => s.myPlayerIds.includes(mySeat[d]))}</b>, partner: <b>{(() => { const d = (["N", "S", "E", "W"] as const).find((x) => s.myPlayerIds.includes(mySeat[x]))!; return name(mySeat[{ N: "S", S: "N", E: "W", W: "E" }[d] as "N"]); })()}</b>
          </p>
        )}
      </div>

      <div className="flex gap-1 p-1 bg-secondary/30 rounded-xl border border-white/5 w-fit flex-wrap">
        {tabBtn("play", isDraft ? "Rozstawienie" : "Stoły i wyniki")}
        {(s.isOrganizer || isFinished) && tabBtn("boards", "Rozdania")}
        {tabBtn("standings", "Klasyfikacja")}
        {s.isOrganizer && tabBtn("history", "Historia zmian")}
        {tabBtn("rules", "Zasady")}
      </div>

      {tab === "play" && (
        <div className="space-y-5">
          {s.isOrganizer && isDraft && tournament && (
            <RosterPanel tournamentId={tournamentId} players={tournament.players} format={tournament.format} tableCount={tournament.tableCount} />
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs uppercase tracking-wider text-muted-foreground mr-1">Runda</span>
            {Array.from({ length: s.roundCount }, (_, i) => i + 1).map((r) => (
              <button
                key={r}
                onClick={() => setViewRound(r)}
                className={`h-8 min-w-8 px-2 rounded-lg text-sm font-mono border transition-all ${r === round ? "bg-primary text-white border-primary" : r === s.currentRound && isActive ? "border-primary/40 text-primary" : "border-white/10 text-muted-foreground hover:text-foreground"}`}
                data-testid={`button-round-${r}`}
              >
                {r}
              </button>
            ))}
            {isActive && round !== s.currentRound && (
              <button onClick={() => setViewRound(null)} className="text-xs text-primary ml-2 underline-offset-2 hover:underline">wróć do bieżącej</button>
            )}
          </div>

          {roundSeats.length === 0 ? (
            <div className="glass-panel rounded-2xl p-8 text-center text-sm text-muted-foreground">Rozstawienie pojawi się, gdy w turnieju będzie komplet graczy (4 na stół).</div>
          ) : (
            roundSeats.map((seat) => {
              const mine = isMine(seat);
              const canEdit = isActive && (s.isOrganizer ? round <= s.currentRound : mine && round === s.currentRound);
              return (
                <div key={seat.tableNumber} className={`glass-panel rounded-2xl overflow-hidden border ${mine ? "border-primary/40" : "border-white/10"}`} data-testid={`card-table-${seat.tableNumber}`}>
                  <div className="flex items-center justify-between px-5 py-3 bg-secondary/40 border-b border-white/5">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center font-mono font-bold text-primary text-sm">{seat.tableNumber}</div>
                      <span className="font-semibold">Stół {seat.tableNumber}</span>
                      {mine && <span className="text-xs text-primary">Twój stół</span>}
                    </div>
                    {!isDraft && (seat.ready
                      ? <span className="text-xs flex items-center gap-1 text-green-400"><CheckCircle2 className="h-3.5 w-3.5" />gotowy</span>
                      : <span className="text-xs flex items-center gap-1 text-muted-foreground"><Clock className="h-3.5 w-3.5" />w grze</span>)}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-white/5">
                    {(["N", "S", "E", "W"] as const).map((d) => {
                      const me = s.myPlayerIds.includes(seat[d]);
                      return (
                        <div key={d} className="p-3">
                          <div className={`text-[10px] font-bold uppercase tracking-widest ${d === "N" || d === "S" ? "text-blue-400" : "text-orange-400"}`}>{d}</div>
                          <div className={`text-sm font-medium truncate ${me ? "text-primary" : ""}`}>{name(seat[d])}</div>
                        </div>
                      );
                    })}
                  </div>
                  {!isDraft && (
                    <div className="p-4 space-y-2 border-t border-white/5">
                      {roundBoards.map((b) => {
                        const res = s.results.find((r) => r.boardId === b.id && r.tableNumber === seat.tableNumber);
                        return (
                          <ResultEntry
                            key={`${b.id}-${res?.id ?? "new"}-${res?.history.length ?? 0}`}
                            tournamentId={tournamentId}
                            board={b}
                            tableNumber={seat.tableNumber}
                            result={res}
                            canEdit={canEdit}
                            isOrganizer={s.isOrganizer}
                            isActive={isActive}
                          />
                        );
                      })}
                      {!s.isOrganizer && !mine && !isFinished && (
                        <p className="text-xs text-muted-foreground italic">Wyniki innych stołów są ukryte do końca turnieju.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "boards" && (
        <div className="space-y-4">
          {s.boards.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center">
              <Layers className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
              <p className="font-semibold">Brak rozdań</p>
              <p className="text-sm text-muted-foreground mt-1 mb-5">Przygotuj zestaw: {s.roundCount} rund po {s.dealsPerRound} rozdania, każda runda z nowymi kartami.</p>
              {s.isOrganizer && isDraft && <Button onClick={handlePrepare} isLoading={prepare.isPending}>Przygotuj rozdania</Button>}
            </div>
          ) : (
            <>
              {s.isOrganizer && isDraft && (
                <p className={`text-sm rounded-xl px-4 py-2.5 border ${boardsComplete ? "bg-green-500/10 border-green-500/20 text-green-300" : "bg-yellow-500/5 border-yellow-500/20 text-yellow-300"}`}>
                  {boardsComplete ? "Wszystkie rozdania mają komplet kart. Przejrzyj je przed startem — potem są zablokowane." : "Niektóre rozdania nie mają jeszcze kart."}
                </p>
              )}
              <div className="grid lg:grid-cols-2 gap-4">
                {[...s.boards].sort((a, b) => a.boardNumber - b.boardNumber).map((b) => (
                  <div key={b.id} className="glass-panel rounded-2xl p-4" data-testid={`card-board-${b.boardNumber}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm">
                        <span className="font-mono font-bold text-primary mr-2">#{b.boardNumber}</span>
                        <span className="text-muted-foreground">runda {b.roundNumber} · rozdaje {b.dealer} · {VUL_LABEL[b.vulnerability]}</span>
                      </div>
                      {s.isOrganizer && isDraft && (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(b)} data-testid={`button-edit-board-${b.boardNumber}`}><Pencil className="h-3.5 w-3.5 mr-1" />Edytuj</Button>
                      )}
                    </div>
                    {b.hands ? <HandDiagram board={b} /> : <p className="text-xs text-muted-foreground italic py-4 text-center">Karty niewidoczne do końca turnieju.</p>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "standings" && (
        <DuplicateStandings state={s} name={name} names={names} title={tournament?.name ?? ""} format={tournament?.format ?? "individual"} />
      )}

      {tab === "history" && <GlobalHistory state={s} />}

      {tab === "rules" && <RulesCard dealsPerRound={s.dealsPerRound} roundCount={s.roundCount} />}

      {editing && <BoardEditor tournamentId={tournamentId} board={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RulesCard({ dealsPerRound, roundCount }: { dealsPerRound: number; roundCount: number }) {
  const items: Array<[string, string]> = [
    ["Ruch", `4 graczy na stół (2–8 stołów), indywidualny schemat Whist. W ${roundCount} rundach partner zmienia się co rundę; przy liczbie rund równej liczbie graczy minus 1 każdy gra z każdym jako partner dokładnie raz. Przeciwnicy są rozkładani możliwie równo, ale przy więcej niż 2 stołach nie zawsze idealnie.`],
    ["Rozdania", `Wszystkie stoły grają w danej rundzie te same ${dealsPerRound} rozdania. Każda runda ma nowe karty, nikt nie gra tego samego rozdania dwa razy.`],
    ["Postęp", "Stół jest gotowy, gdy każde jego rozdanie ma wynik: rozegrane, 4 pasy albo przerwane. Gdy wszystkie stoły są gotowe, runda zmienia się sama. Ostatnią rundę organizator zamyka przyciskiem Zakończ."],
    ["Punktacja", "Zapis duplikatowy bez honorów. Cross-IMP: wynik NS porównany z każdym innym stołem na tym rozdaniu (tabela WBF), uśredniony."],
    ["4 pasy", "Rozdanie spasowane zawsze daje 0 IMP przy tym stole i liczy się jako ocenione. Dla innych stołów to wynik 0 do porównania (domowy wyjątek)."],
    ["Przerwane", "Tylko organizator. Rozdanie nie wchodzi do porównań ani do średniej."],
    ["Brak porównania", "Wartość „czeka na porównanie” to nie zero — drugi stół jeszcze nie wpisał wyniku."],
    ["Korekty", "Każda poprawka wymaga powodu i trafia do historii. Usunąć wynik może tylko organizator w trakcie gry. Po zakończeniu wyniki są niezmienne."],
    ["Prywatność", "Uczestnik widzi tylko swoje stoły. Karty i klasyfikacja są jawne dla wszystkich dopiero po zakończeniu turnieju; wcześniej mogłyby zdradzić przyszłe rozdania."],
  ];
  return (
    <div className="glass-panel rounded-2xl p-6">
      <div className="flex items-center gap-2 mb-4"><Scale className="h-5 w-5 text-primary" /><h3 className="text-xl font-display font-bold">Zasady tego turnieju</h3></div>
      <dl className="grid md:grid-cols-[160px_1fr] gap-x-6 gap-y-3 text-sm">
        {items.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-semibold text-foreground">{k}</dt>
            <dd className="text-muted-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}


function GlobalHistory({ state }: { state: DuplicateState }) {
  const entries: DuplicateAudit[] = (state.audit ?? state.results.flatMap((r) => r.history))
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (entries.length === 0) {
    return <div className="glass-panel rounded-2xl p-8 text-center text-sm text-muted-foreground">Bez korekt. Każda poprawka i usunięcie pojawi się tutaj z powodem.</div>;
  }
  return (
    <div className="glass-panel rounded-2xl divide-y divide-white/5" data-testid="list-audit">
      {entries.map((h, i) => (
        <div key={i} className="px-4 py-3 text-xs space-y-1">
          <div className="flex justify-between gap-3">
            <span className="italic text-muted-foreground">„{h.reason}”</span>
            <span className="text-muted-foreground shrink-0">{new Date(h.createdAt).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })}</span>
          </div>
          <div className="font-mono text-[11px]">
            <span className="text-orange-400 line-through opacity-80">{auditSummary(h.oldData)}</span>
            <span className="mx-1.5 text-muted-foreground">→</span>
            <span className="text-blue-400">{auditSummary(h.newData)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
