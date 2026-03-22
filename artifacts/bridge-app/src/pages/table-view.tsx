import { useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useJoinTournament, useGetTournamentRounds, useLogout, useSelfJoinTournament, getJoinTournamentQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Users, Hash, RefreshCw, ArrowLeft, LogOut, CalendarDays, UserCheck, UserPlus, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";

function VulnBadge({ vuln }: { vuln: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    none: { label: "Obie po", cls: "bg-slate-500/20 text-slate-300 border-slate-500/30" },
    ns: { label: "NS przed", cls: "bg-blue-500/20 text-blue-300 border-blue-500/30" },
    ew: { label: "EW przed", cls: "bg-orange-500/20 text-orange-300 border-orange-500/30" },
    both: { label: "Obie przed", cls: "bg-red-500/20 text-red-300 border-red-500/30" },
  };
  const info = map[vuln] ?? { label: vuln, cls: "bg-secondary/50 text-muted-foreground border-white/10" };
  return <span className={`text-xs font-medium px-2 py-0.5 rounded border ${info.cls}`}>{info.label}</span>;
}

function TableCard({
  tableNumber,
  tableName,
  ns,
  ew,
  isHighlighted,
  myPlayerId,
}: {
  tableNumber: number;
  tableName?: string;
  ns: { fullName: string; nickname?: string | null; playerId?: string }[];
  ew: { fullName: string; nickname?: string | null; playerId?: string }[];
  isHighlighted?: boolean;
  myPlayerId?: string | null;
}) {
  const renderPlayer = (p: { fullName: string; nickname?: string | null; playerId?: string }, i: number) => {
    const isMe = !!myPlayerId && p.playerId === myPlayerId;
    return (
      <li key={i} className={`flex items-center gap-1.5 ${isMe ? "text-primary font-bold" : ""}`}>
        {isMe && <UserCheck className="h-3.5 w-3.5 shrink-0 text-primary" />}
        <span className={isMe ? "text-primary" : "font-medium text-foreground"}>{p.fullName}</span>
        {p.nickname && <span className="text-xs text-muted-foreground">({p.nickname})</span>}
        {isMe && <span className="text-xs text-primary/70 ml-0.5">– ty</span>}
      </li>
    );
  };

  return (
    <div className={`glass-panel rounded-2xl p-6 border ${isHighlighted ? "border-primary/50 ring-1 ring-primary/30" : "border-white/10"}`}>
      <div className="flex items-center gap-3 mb-5">
        <div className={`h-10 w-10 rounded-xl ${isHighlighted ? "bg-primary/30 border-primary/50" : "bg-primary/20 border-primary/30"} flex items-center justify-center border`}>
          <span className="font-mono font-bold text-primary text-lg">{tableNumber}</span>
        </div>
        <div>
          <h3 className="text-lg font-bold text-foreground">{tableName || `Stół ${tableNumber}`}</h3>
          {isHighlighted && (
            <div className="flex items-center gap-1 text-xs text-primary/80 mt-0.5">
              <MapPin className="h-3 w-3" />
              Twój stół
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-blue-400 mb-3">NS (Północ–Południe)</div>
          {ns.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">Brak graczy</p>
          ) : (
            <ul className="space-y-2">{ns.map(renderPlayer)}</ul>
          )}
        </div>

        <div className="bg-orange-500/10 border border-orange-500/20 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-orange-400 mb-3">EW (Wschód–Zachód)</div>
          {ew.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">Brak graczy</p>
          ) : (
            <ul className="space-y-2">{ew.map(renderPlayer)}</ul>
          )}
        </div>
      </div>
    </div>
  );
}

function RoundInfoPanel({ tournamentId, currentRound, tableNames }: {
  tournamentId: string;
  currentRound: number;
  tableNames: Record<string, string>;
}) {
  const { data: roundsData } = useGetTournamentRounds(tournamentId);
  const round = roundsData?.rounds.find((r) => r.roundNumber === currentRound);
  const isIndividual = roundsData?.format === "individual";

  if (!roundsData || !round) return null;

  return (
    <div className="mb-8">
      <div className="flex items-center gap-3 mb-4">
        <CalendarDays className="h-5 w-5 text-primary" />
        <h2 className="text-xl font-bold text-foreground">
          Runda {currentRound} z {roundsData.rounds.length}
        </h2>
        <span className="bg-green-500/20 text-green-400 text-xs font-medium px-2 py-0.5 rounded border border-green-500/20">● Trwa teraz</span>
      </div>

      <div className="space-y-4">
        {round.tables.map((t) => (
          <div key={t.tableNumber} className={`glass-panel rounded-2xl border overflow-hidden ${t.isBye ? "border-yellow-500/20" : "border-white/10"}`}>
            <div className="flex items-center justify-between px-5 py-3 bg-secondary/40 border-b border-white/5">
              <div className="flex items-center gap-3">
                <div className="h-8 w-8 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
                  <span className="font-mono font-bold text-primary text-sm">{t.tableNumber}</span>
                </div>
                <span className="font-semibold text-foreground">{tableNames[String(t.tableNumber)] || t.tableName}</span>
                {t.isBye && <span className="text-xs text-yellow-400 border border-yellow-500/30 bg-yellow-500/10 px-2 py-0.5 rounded">niekompletny</span>}
              </div>
            </div>

            {isIndividual ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-white/5">
                {([
                  { label: "N", name: "Północ", player: t.nsPair[0], cls: "text-blue-400", bg: "bg-blue-500/10 border-blue-500/20" },
                  { label: "S", name: "Południe", player: t.nsPair[1], cls: "text-sky-400", bg: "bg-sky-500/10 border-sky-500/20" },
                  { label: "E", name: "Wschód", player: t.ewPair[0], cls: "text-orange-400", bg: "bg-orange-500/10 border-orange-500/20" },
                  { label: "W", name: "Zachód", player: t.ewPair[1], cls: "text-amber-400", bg: "bg-amber-500/10 border-amber-500/20" },
                ] as const).map(({ label, name, player }) => (
                  <div key={label} className="p-4">
                    <div className={`text-xs font-bold uppercase tracking-widest mb-2 ${
                      label === "N" ? "text-blue-400" : label === "S" ? "text-sky-400" : label === "E" ? "text-orange-400" : "text-amber-400"
                    }`}>{label} ({name})</div>
                    {player ? (
                      <div className="text-sm font-medium text-foreground">
                        {player.fullName}{player.nickname ? <span className="text-xs text-muted-foreground ml-1">({player.nickname})</span> : null}
                      </div>
                    ) : (
                      <p className="text-muted-foreground text-sm italic">Brak</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/5">
                <div className="p-4">
                  <div className="text-xs font-bold uppercase tracking-widest text-blue-400 mb-2">NS (Północ–Południe)</div>
                  {t.nsPair.length === 0 ? (
                    <p className="text-muted-foreground text-sm italic">Brak</p>
                  ) : (
                    <ul className="space-y-1">
                      {t.nsPair.map((p, i) => (
                        <li key={i} className="text-sm font-medium text-foreground">
                          {p.fullName}{p.nickname ? <span className="text-xs text-muted-foreground ml-1">({p.nickname})</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="p-4">
                  <div className="text-xs font-bold uppercase tracking-widest text-orange-400 mb-2">EW (Wschód–Zachód)</div>
                  {t.ewPair.length === 0 ? (
                    <p className="text-muted-foreground text-sm italic">Brak</p>
                  ) : (
                    <ul className="space-y-1">
                      {t.ewPair.map((p, i) => (
                        <li key={i} className="text-sm font-medium text-foreground">
                          {p.fullName}{p.nickname ? <span className="text-xs text-muted-foreground ml-1">({p.nickname})</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            <div className="px-5 pb-4 pt-2 border-t border-white/5 bg-secondary/20">
              <div className="flex flex-wrap gap-2">
                {t.deals.map((d) => (
                  <div key={d.dealNumber} className="bg-secondary/60 border border-white/5 rounded-lg px-3 py-1.5 text-xs flex items-center gap-2">
                    <span className="font-mono text-muted-foreground">#{d.absoluteBoardNumber}</span>
                    <span className="text-foreground font-medium">Rozdaje: <span className="text-primary font-bold">{d.dealer}</span></span>
                    <VulnBadge vuln={d.vulnerability} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TournamentView({ code }: { code: string }) {
  const queryClient = useQueryClient();
  const { data: tournament, isLoading, isError, refetch, isFetching } = useJoinTournament(code);
  const selfJoinMutation = useSelfJoinTournament();

  const handleSelfJoin = () => {
    selfJoinMutation.mutate({ code }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getJoinTournamentQueryKey(code) });
      },
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-48 rounded-2xl bg-secondary/20 animate-pulse border border-white/5" />
        ))}
      </div>
    );
  }

  if (isError || !tournament) {
    return (
      <div className="glass-panel rounded-3xl p-12 text-center">
        <div className="h-16 w-16 rounded-full bg-destructive/20 flex items-center justify-center mx-auto mb-4">
          <Hash className="h-8 w-8 text-destructive" />
        </div>
        <h3 className="text-xl font-bold mb-2 text-foreground">Nie znaleziono turnieju</h3>
        <p className="text-muted-foreground">
          Kod <span className="font-mono font-bold text-primary">{code}</span> jest nieprawidłowy lub turniej już się zakończył.
        </p>
        <Link href="/stol">
          <Button variant="outline" className="mt-6">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć
          </Button>
        </Link>
      </div>
    );
  }

  const formatLabel = (f: string) => {
    if (f === "pairs") return "Pary";
    if (f === "individual") return "Indywidualny";
    return f;
  };

  const scoringLabel = (s: string) => {
    if (s === "imp_table") return "IMP stołowe";
    if (s === "matchpoints") return "Maxy";
    return s;
  };

  const statusLabel = (s: string) => {
    if (s === "active") return "Aktywny";
    if (s === "draft") return "Szkic";
    if (s === "finished") return "Zakończony";
    return s;
  };

  const isActive = tournament.status === "active";
  const currentRound = tournament.currentRound ?? 1;
  const tableNamesMap = (tournament.tableNames ?? {}) as Record<string, string>;
  const myPlayerId = tournament.myPlayerId ?? null;
  const myTableNumber = tournament.myTableNumber ?? null;
  const amIRegistered = !!myPlayerId;

  // Build initial seat map (for non-active view)
  const tables: Map<number, { ns: { fullName: string; nickname?: string | null; playerId: string }[]; ew: { fullName: string; nickname?: string | null; playerId: string }[] }> = new Map();
  for (let i = 1; i <= tournament.tableCount; i++) {
    tables.set(i, { ns: [], ew: [] });
  }
  for (const tp of tournament.players) {
    if (tp.tableNumber) {
      const table = tables.get(tp.tableNumber) ?? { ns: [], ew: [] };
      const entry = { fullName: tp.player?.fullName ?? "?", nickname: tp.player?.nickname, playerId: tp.playerId };
      if (tp.side === "NS") table.ns.push(entry);
      else if (tp.side === "EW") table.ew.push(entry);
      else table.ns.push(entry);
      tables.set(tp.tableNumber, table);
    }
  }

  return (
    <div>
      <div className="glass-panel rounded-3xl p-8 mb-8 relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground mb-2">{tournament.name}</h1>
            <div className="flex flex-wrap gap-3 text-sm">
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                Format: <span className="font-medium text-foreground">{formatLabel(tournament.format)}</span>
              </span>
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                Punktacja: <span className="font-medium text-foreground">{scoringLabel(tournament.scoringMode)}</span>
              </span>
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                {tournament.tableCount} stołów · {tournament.roundCount} rund · {tournament.dealsPerRound} rozdań
              </span>
              <span className={`rounded-lg px-3 py-1.5 font-medium ${
                tournament.status === "active"
                  ? "bg-green-500/20 text-green-400 border border-green-500/20"
                  : tournament.status === "finished"
                  ? "bg-secondary/50 border border-white/5 text-muted-foreground"
                  : "bg-secondary/50 border border-white/5 text-muted-foreground"
              }`}>
                {statusLabel(tournament.status)}
              </span>
              {isActive && (
                <span className="bg-primary/10 border border-primary/20 rounded-lg px-3 py-1.5 text-primary font-medium">
                  Runda {currentRound}/{tournament.roundCount}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="bg-primary/10 border border-primary/20 rounded-xl px-5 py-3 text-center">
              <div className="text-xs text-primary/70 uppercase tracking-wider mb-0.5">Kod</div>
              <div className="font-mono text-xl font-bold text-primary tracking-widest">{tournament.joinCode}</div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => refetch()} isLoading={isFetching} title="Odśwież">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Player status panel */}
      {!amIRegistered ? (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-cyan-500/30 bg-cyan-500/5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <UserPlus className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="font-bold text-foreground">Nie jesteś jeszcze uczestnikiem</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Dołącz do turnieju, żeby organizator mógł przypisać Ci miejsce przy stole.
                </p>
              </div>
            </div>
            <Button
              onClick={handleSelfJoin}
              isLoading={selfJoinMutation.isPending}
              className="shrink-0"
            >
              <UserPlus className="h-4 w-4 mr-2" />
              Dołącz do turnieju
            </Button>
          </div>
          {selfJoinMutation.isError && (
            <p className="mt-3 text-sm text-destructive">Nie udało się dołączyć. Spróbuj ponownie.</p>
          )}
        </div>
      ) : myTableNumber === null ? (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-yellow-500/30 bg-yellow-500/5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-yellow-500/20 border border-yellow-500/30 flex items-center justify-center shrink-0">
              <UserCheck className="h-5 w-5 text-yellow-400" />
            </div>
            <div>
              <h3 className="font-bold text-foreground">Jesteś na liście uczestników</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Czekasz na przypisanie do stołu przez organizatora. Odśwież stronę, żeby zobaczyć aktualizacje.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-primary/30 bg-primary/5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center shrink-0">
              <MapPin className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h3 className="font-bold text-foreground">Twoje miejsce: Stół {myTableNumber}</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Twoje przypisanie jest zaznaczone poniżej.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Active tournament: show current round plan */}
      {isActive && (
        <RoundInfoPanel
          tournamentId={tournament.id}
          currentRound={currentRound}
          tableNames={tableNamesMap}
        />
      )}

      {/* Static seating (always visible) */}
      <div className="flex items-center gap-3 mb-6">
        <Users className="h-5 w-5 text-muted-foreground" />
        <h2 className="text-xl font-bold text-foreground">
          {isActive ? "Stałe rozmieszczenie (NS)" : `Rozmieszczenie przy stołach (${tournament.players.filter((p) => p.tableNumber).length} z ${tournament.players.length} graczy)`}
        </h2>
      </div>

      {isActive && (
        <p className="text-sm text-muted-foreground mb-4">
          Poniżej widoczne są stałe miejsca NS. W każdej rundzie para EW rotuje do następnego stołu (plan powyżej).
        </p>
      )}

      {tables.size === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-muted-foreground">
          Gracze nie zostali jeszcze przypisani do stołów.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {Array.from(tables.entries()).map(([tableNum, { ns, ew }]) => (
            <TableCard
              key={tableNum}
              tableNumber={tableNum}
              tableName={tableNamesMap[String(tableNum)]}
              ns={ns}
              ew={ew}
              isHighlighted={myTableNumber === tableNum}
              myPlayerId={myPlayerId}
            />
          ))}
        </div>
      )}

      {tournament.players.filter((p) => !p.tableNumber).length > 0 && (
        <div className="mt-8 glass-panel rounded-2xl p-6 border border-white/10">
          <h3 className="font-bold mb-4 text-muted-foreground">Bez przypisanego stołu</h3>
          <div className="flex flex-wrap gap-2">
            {tournament.players
              .filter((p) => !p.tableNumber)
              .map((tp) => {
                const isMe = myPlayerId === tp.playerId;
                return (
                  <span
                    key={tp.id}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium border ${isMe ? "bg-primary/20 text-primary border-primary/30" : "bg-secondary/50 text-foreground border-white/5"}`}
                  >
                    {tp.player?.fullName}
                    {isMe && " (ty)"}
                  </span>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function TableViewPage() {
  const [, params] = useRoute("/stol/:code");
  const urlCode = params?.code?.toUpperCase() ?? "";
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const logoutMutation = useLogout();

  const [inputCode, setInputCode] = useState("");
  const [submittedCode, setSubmittedCode] = useState(urlCode);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = inputCode.trim().toUpperCase();
    if (c.length >= 4) setSubmittedCode(c);
  };

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        queryClient.clear();
        setLocation("/");
      },
    });
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-white/5 bg-background/80 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-primary to-cyan-400 flex items-center justify-center shadow-lg shadow-primary/20">
              <span className="text-white text-base font-bold">♣</span>
            </div>
            <div>
              <span className="font-display font-bold text-lg text-foreground">BrydżTurniej</span>
              <span className="text-muted-foreground text-sm ml-2">/ Widok stołu</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => setLocation("/home")}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Wróć
            </Button>
            <span className="text-sm text-muted-foreground hidden sm:block">{user?.fullName}</span>
            <Button variant="ghost" size="sm" onClick={handleLogout} isLoading={logoutMutation.isPending}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-8 py-12">
        {!submittedCode ? (
          <div className="max-w-md mx-auto">
            <div className="glass-panel rounded-3xl p-10 text-center">
              <div className="h-20 w-20 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-6">
                <Hash className="h-10 w-10 text-primary" />
              </div>
              <h2 className="text-2xl font-bold text-foreground mb-2">Dołącz do turnieju</h2>
              <p className="text-muted-foreground mb-8">
                Wpisz kod turnieju otrzymany od organizatora, aby zobaczyć rozmieszczenie graczy.
              </p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                  placeholder="np. ABCD12"
                  className="text-center font-mono text-xl tracking-widest h-14 text-2xl"
                  maxLength={8}
                  autoFocus
                />
                <Button type="submit" className="w-full" disabled={inputCode.trim().length < 4}>
                  Sprawdź stół
                </Button>
              </form>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <button
                onClick={() => setSubmittedCode("")}
                className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Wpisz inny kod
              </button>
            </div>
            <TournamentView code={submittedCode} />
          </>
        )}
      </div>
    </div>
  );
}
