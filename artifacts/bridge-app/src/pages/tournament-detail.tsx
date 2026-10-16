import { useState, useEffect } from "react";
import { useRoute } from "wouter";
import {
  useGetTournament,
  useDeleteTournament,
  useGetPlayers,
  useAddTournamentPlayer,
  useUpdateTournamentPlayer,
  useRemoveTournamentPlayer,
  useUpdateTableNames,
  useUpdateTournamentStatus,
  useUpdateTournamentRound,
  useGetTournamentRounds,
  useGetTournamentResults,
  useGetTournamentStandings,
  getGetTournamentQueryKey,
  getGetTournamentRoundsQueryKey,
  getTournamentResultsQueryKey,
  getTournamentStandingsQueryKey,
} from "@workspace/api-client-react";
import type { RoundPlan, ErrorResponse, BoardResult, StandingEntry } from "@workspace/api-client-react";
import type { ErrorType } from "@workspace/api-client-react";
import { contractLabel, nsScoreLabel, calculateTableImps, impLabel } from "@/utils/bridgeScoring";
import type { Suit, Doubled, Direction } from "@/utils/bridgeScoring";
import { useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Trash2,
  ArrowLeft,
  UserPlus,
  Trophy,
  Pencil,
  Check,
  X,
  Users,
  Play,
  Square,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  ClipboardList,
  CheckCircle2,
  BarChart3,
  Medal,
  Shuffle,
  MapPin,
} from "lucide-react";
import { Link } from "wouter";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n";
import { TournamentStatsTab } from "@/components/tournament-stats-tab";
import { DuplicateTournamentPanel } from "@/components/duplicate/duplicate-tournament-panel";
import { TournamentExportTab } from "@/components/tournament-export-tab";
import { Download } from "lucide-react";

const addPlayerSchema = z.object({
  playerId: z.string().min(1, "Wybierz gracza"),
  tableNumber: z.coerce.number().optional().nullable(),
  side: z.string().optional().nullable(),
});

type AddPlayerForm = z.infer<typeof addPlayerSchema>;

function TableCard({
  tableNum,
  tableName,
  players,
  allPlayers,
  onUpdateAssignment,
  onRemovePlayer,
  onSaveName,
  isUpdating,
}: {
  tableNum: number;
  tableName: string;
  players: Array<{ id: string; playerId: string; side?: string | null; player?: { fullName: string; nickname?: string | null } | null }>;
  allPlayers: Array<{ id: string; fullName: string; nickname?: string | null }>;
  onUpdateAssignment: (playerId: string, tableNumber: number | null, side: string | null) => void;
  onRemovePlayer: (playerId: string) => void;
  onSaveName: (tableNum: number, name: string) => void;
  isUpdating: boolean;
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(tableName);

  useEffect(() => {
    setNameValue(tableName);
  }, [tableName]);

  const nsPlayers = players.filter((p) => p.side === "NS");
  const ewPlayers = players.filter((p) => p.side === "EW");
  const occupancy = players.length;
  const isFull = occupancy >= 4;

  const saveName = () => {
    onSaveName(tableNum, nameValue.trim() || `Stół ${tableNum}`);
    setEditingName(false);
  };

  const cancelName = () => {
    setNameValue(tableName);
    setEditingName(false);
  };

  return (
    <div className={`glass-panel rounded-2xl border ${isFull ? "border-primary/30" : "border-white/10"} overflow-hidden`}>
      <div className="flex items-center justify-between px-5 py-3 bg-secondary/40 border-b border-white/5">
        {editingName ? (
          <div className="flex items-center gap-2 flex-1">
            <Input
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              className="h-7 text-sm px-2 py-0 w-48"
              onKeyDown={(e) => { if (e.key === "Enter") saveName(); if (e.key === "Escape") cancelName(); }}
              autoFocus
            />
            <button onClick={saveName} disabled={isUpdating} className="text-green-400 hover:text-green-300 transition-colors p-1">
              <Check className="h-4 w-4" />
            </button>
            <button onClick={cancelName} className="text-muted-foreground hover:text-foreground transition-colors p-1">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            className="flex items-center gap-2 group text-left"
            onClick={() => setEditingName(true)}
          >
            <span className="font-semibold text-foreground">{tableName}</span>
            <Pencil className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
        )}
        <div className="flex items-center gap-2 shrink-0 ml-3">
          <div className={`text-xs font-medium px-2 py-0.5 rounded-full ${isFull ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"}`}>
            {occupancy}/4
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-white/5">
        <SideColumn label="NS" players={nsPlayers} canAdd={nsPlayers.length < 2 && !isFull} tableNum={tableNum} allPlayers={allPlayers} onUpdateAssignment={onUpdateAssignment} onRemovePlayer={onRemovePlayer} />
        <SideColumn label="EW" players={ewPlayers} canAdd={ewPlayers.length < 2 && !isFull} tableNum={tableNum} allPlayers={allPlayers} onUpdateAssignment={onUpdateAssignment} onRemovePlayer={onRemovePlayer} />
      </div>
    </div>
  );
}

function SideColumn({
  label,
  players,
  canAdd: _canAdd,
  tableNum: _tableNum,
  allPlayers: _allPlayers,
  onRemovePlayer,
}: {
  label: string;
  players: Array<{ id: string; playerId: string; side?: string | null; player?: { fullName: string; nickname?: string | null } | null }>;
  canAdd: boolean;
  tableNum: number;
  allPlayers: Array<{ id: string; fullName: string; nickname?: string | null }>;
  onUpdateAssignment: (playerId: string, tableNumber: number | null, side: string | null) => void;
  onRemovePlayer: (playerId: string) => void;
}) {
  return (
    <div className="p-4 space-y-2">
      <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">{label}</div>
      {[0, 1].map((seat) => {
        const p = players[seat];
        return (
          <div key={seat} className={`rounded-lg px-3 py-2 text-sm min-h-[38px] flex items-center justify-between gap-2 ${p ? "bg-primary/10 border border-primary/20" : "bg-secondary/30 border border-white/5 border-dashed"}`}>
            {p ? (
              <>
                <div>
                  <div className="font-medium text-foreground leading-tight">{p.player?.fullName ?? "—"}</div>
                  {p.player?.nickname && <div className="text-xs text-muted-foreground">{p.player.nickname}</div>}
                </div>
                <button onClick={() => onRemovePlayer(p.playerId)} className="text-muted-foreground hover:text-destructive transition-colors shrink-0 p-0.5 rounded" title="Usuń z turnieju">
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <span className="text-muted-foreground text-xs italic">wolne miejsce</span>
            )}
          </div>
        );
      })}
    </div>
  );
}


function RoundPlanView({ round, tableNames, isIndividual }: { round: RoundPlan; tableNames: Record<string, string>; isIndividual?: boolean }) {
  return (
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
                { label: "N", name: "Północ", player: t.nsPair[0], colorCls: "text-blue-400" },
                { label: "S", name: "Południe", player: t.nsPair[1], colorCls: "text-sky-400" },
                { label: "E", name: "Wschód", player: t.ewPair[0], colorCls: "text-orange-400" },
                { label: "W", name: "Zachód", player: t.ewPair[1], colorCls: "text-amber-400" },
              ] as const).map(({ label, name, player, colorCls }) => (
                <div key={label} className="p-4">
                  <div className={`text-xs font-bold uppercase tracking-widest mb-3 ${colorCls}`}>{label} – {name}</div>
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
                <div className="text-xs font-bold uppercase tracking-widest text-blue-400 mb-3">NS (Północ–Południe)</div>
                {t.nsPair.length === 0 ? (
                  <p className="text-muted-foreground text-sm italic">Brak graczy</p>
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
                <div className="text-xs font-bold uppercase tracking-widest text-orange-400 mb-3">EW (Wschód–Zachód)</div>
                {t.ewPair.length === 0 ? (
                  <p className="text-muted-foreground text-sm italic">Brak graczy</p>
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
            <div className="text-xs text-muted-foreground mb-2 font-medium uppercase tracking-wider">Rozdania</div>
            <div className="flex flex-wrap gap-2">
              {t.deals.map((d) => (
                <div key={d.dealNumber} className="bg-secondary/60 border border-white/5 rounded-lg px-3 py-1.5 text-xs flex items-center gap-2">
                  <span className="font-mono text-muted-foreground">#{d.absoluteBoardNumber}</span>
                  <span className="text-foreground font-medium">Rozdaje: {d.dealer}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function TournamentDetail() {
  const [, params] = useRoute("/tournaments/:id");
  const id = params?.id || "";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: tournament, isLoading } = useGetTournament(id);
  const { data: allPlayers } = useGetPlayers();
  const { data: roundsData } = useGetTournamentRounds(id, {
    query: { enabled: !!tournament && tournament.scoringMode !== "cross_imp", queryKey: getGetTournamentRoundsQueryKey(id) },
  });

  const deleteMutation = useDeleteTournament();
  const addPlayerMutation = useAddTournamentPlayer();
  const updatePlayerMutation = useUpdateTournamentPlayer();
  const removePlayerMutation = useRemoveTournamentPlayer();
  const updateTableNamesMutation = useUpdateTableNames();
  const updateStatusMutation = useUpdateTournamentStatus();
  const updateRoundMutation = useUpdateTournamentRound();

  const { data: resultsData } = useGetTournamentResults(id, {
    query: { enabled: !!id && tournament?.status !== "draft" && tournament?.scoringMode !== "cross_imp", queryKey: getTournamentResultsQueryKey(id) },
  });

  const { data: standingsData } = useGetTournamentStandings(id, {
    query: {
      enabled: !!id && tournament?.status !== "draft" && tournament?.scoringMode === "imp_table",
      refetchInterval: tournament?.status === "active" ? 15_000 : false,
      queryKey: getTournamentStandingsQueryKey(id),
    },
  });

  const [isAddPlayerOpen, setIsAddPlayerOpen] = useState(false);
  const [localTableNames, setLocalTableNames] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<"tables" | "rounds" | "results" | "standings" | "stats" | "export">("tables");
  const { t: tr } = useI18n();
  const [viewingRound, setViewingRound] = useState<number>(1);
  const [assigningPlayer, setAssigningPlayer] = useState<{ playerId: string; name: string } | null>(null);
  const [assignTable, setAssignTable] = useState<string>("");
  const [assignSide, setAssignSide] = useState<string>("");

  useEffect(() => {
    if (tournament?.tableNames) {
      setLocalTableNames(tournament.tableNames);
    }
  }, [tournament?.tableNames]);

  useEffect(() => {
    if (tournament?.currentRound) {
      setViewingRound(tournament.currentRound);
    }
  }, [tournament?.currentRound]);

  const form = useForm<AddPlayerForm>({
    resolver: zodResolver(addPlayerSchema),
  });

  const getTableName = (num: number) =>
    localTableNames[String(num)] || `Stół ${num}`;

  const handleSaveTableName = (tableNum: number, name: string) => {
    const newNames = { ...localTableNames, [String(tableNum)]: name };
    setLocalTableNames(newNames);
    updateTableNamesMutation.mutate(
      { id, data: newNames },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          queryClient.invalidateQueries({ queryKey: getGetTournamentRoundsQueryKey(id) });
        },
        onError: () => toast({ title: "Błąd zapisu nazwy", variant: "destructive" }),
      },
    );
  };

  const handleStartTournament = () => {
    if (!confirm("Czy na pewno chcesz rozpocząć turniej? Po starcie skład stołów jest zablokowany i system wygeneruje plan rund.")) return;
    updateStatusMutation.mutate(
      { id, data: { action: "start" } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          queryClient.invalidateQueries({ queryKey: getGetTournamentRoundsQueryKey(id) });
          setActiveTab("rounds");
          toast({ title: "Turniej rozpoczęty! Plan rund wygenerowany." });
        },
        onError: (err: ErrorType<ErrorResponse>) => {
          const msg = (err.data as ErrorResponse | null)?.error || "Błąd podczas startu turnieju";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleFinishTournament = () => {
    if (!confirm("Czy na pewno chcesz zakończyć turniej?")) return;
    updateStatusMutation.mutate(
      { id, data: { action: "finish" } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          toast({ title: "Turniej zakończony" });
        },
        onError: (err: ErrorType<ErrorResponse>) => {
          const msg = (err.data as ErrorResponse | null)?.error || "Błąd podczas kończenia turnieju";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleSetRound = (roundNum: number) => {
    updateRoundMutation.mutate(
      { id, data: { currentRound: roundNum } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          setViewingRound(roundNum);
          toast({ title: `Runda ${roundNum} aktywna` });
        },
        onError: (err: ErrorType<ErrorResponse>) => {
          const msg = (err.data as ErrorResponse | null)?.error || "Błąd zmiany rundy";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const onAddPlayer = (data: AddPlayerForm) => {
    addPlayerMutation.mutate(
      {
        id,
        data: {
          playerId: data.playerId,
          tableNumber: data.tableNumber || undefined,
          side: data.side || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          setIsAddPlayerOpen(false);
          form.reset();
          toast({ title: "Dodano gracza do turnieju" });
        },
        onError: (err: ErrorType<unknown>) => {
          const errData = err.data as { error?: string } | null;
          const msg = errData?.error || err.message || "Błąd podczas dodawania gracza";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleUpdateAssignment = (playerId: string, tableNumber: number | null, side: string | null) => {
    updatePlayerMutation.mutate(
      { id, playerId, data: { tableNumber, side } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          toast({ title: "Zaktualizowano przypisanie" });
        },
        onError: (err: ErrorType<unknown>) => {
          const errData = err.data as { error?: string } | null;
          const msg = errData?.error || err.message || "Błąd podczas aktualizacji";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleRemovePlayer = (playerId: string) => {
    if (confirm("Na pewno usunąć tego gracza z turnieju?")) {
      removePlayerMutation.mutate(
        { id, playerId },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
            toast({ title: "Usunięto gracza" });
          },
        },
      );
    }
  };

  const handleAutoAssign = () => {
    if (!tournament) return;
    const players = [...tournament.players];
    const tableNums = Array.from({ length: tournament.tableCount }, (_, i) => i + 1);

    // Build a seat map: for each table+side track how many are filled
    const seatsFilled: Record<string, number> = {};
    for (const tn of tableNums) {
      seatsFilled[`${tn}-NS`] = players.filter((p) => p.tableNumber === tn && p.side === "NS").length;
      seatsFilled[`${tn}-EW`] = players.filter((p) => p.tableNumber === tn && p.side === "EW").length;
    }

    // Find empty seats in order: table 1 NS, table 1 EW, table 2 NS, …
    const emptySeats: Array<{ table: number; side: string }> = [];
    for (const tn of tableNums) {
      for (const side of ["NS", "EW"]) {
        const slots = 2 - (seatsFilled[`${tn}-${side}`] ?? 0);
        for (let s = 0; s < slots; s++) emptySeats.push({ table: tn, side });
      }
    }

    const unassigned = players.filter((p) => p.tableNumber == null);
    const toAssign = unassigned.slice(0, emptySeats.length);

    if (toAssign.length === 0) {
      toast({ title: "Brak graczy do przypisania" });
      return;
    }

    toAssign.forEach((tp, i) => {
      const seat = emptySeats[i];
      updatePlayerMutation.mutate(
        { id, playerId: tp.playerId, data: { tableNumber: seat.table, side: seat.side } },
        {
          onSuccess: () => {
            if (i === toAssign.length - 1) {
              queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
              toast({ title: `Przypisano ${toAssign.length} graczy automatycznie` });
            }
          },
          onError: () => toast({ title: "Błąd auto-przypisania", variant: "destructive" }),
        },
      );
    });
  };

  const handleDeleteTournament = () => {
    if (confirm("Czy na pewno chcesz usunąć ten turniej? Tej operacji nie można cofnąć.")) {
      deleteMutation.mutate(
        { id },
        {
          onSuccess: () => { window.location.href = "/tournaments"; },
        },
      );
    }
  };

  const copyJoinCode = () => {
    if (tournament) {
      navigator.clipboard.writeText(tournament.joinCode);
      toast({ title: "Skopiowano kod do schowka" });
    }
  };

  if (isLoading) {
    return (
      <MainLayout>
        <div className="animate-pulse space-y-8">
          <div className="h-10 w-32 bg-secondary/30 rounded" />
          <div className="h-32 bg-secondary/20 rounded-2xl" />
          <div className="h-64 bg-secondary/10 rounded-2xl" />
        </div>
      </MainLayout>
    );
  }

  if (!tournament) return <MainLayout>Nie znaleziono turnieju</MainLayout>;

  if (tournament.scoringMode === "cross_imp") {
    return (
      <MainLayout>
        <div className="mb-6">
          <Link href="/tournaments" className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Powrót do turniejów
          </Link>
        </div>
        <DuplicateTournamentPanel tournamentId={id} />
      </MainLayout>
    );
  }

  const availablePlayers = allPlayers?.filter((p) => !tournament.players.some((tp) => tp.playerId === p.id)) || [];
  const assignedPlayers = tournament.players.filter((p) => p.tableNumber != null);
  const unassignedPlayers = tournament.players.filter((p) => p.tableNumber == null);
  const tables = Array.from({ length: tournament.tableCount }, (_, i) => i + 1);
  const selectedTable = form.watch("tableNumber");
  const selectedSide = form.watch("side");
  const playersAtSelectedTable = selectedTable ? tournament.players.filter((p) => p.tableNumber === Number(selectedTable)) : [];
  const playersAtSelectedSide = selectedSide ? playersAtSelectedTable.filter((p) => p.side === selectedSide) : [];
  const tableIsFull = playersAtSelectedTable.length >= 4;
  const sideIsFull = !!selectedSide && playersAtSelectedSide.length >= 2;

  const isActive = tournament.status === "active";
  const isFinished = tournament.status === "finished";
  const isDraft = tournament.status === "draft";

  const currentRound = tournament.currentRound ?? 1;
  const roundCount = tournament.roundCount;

  const currentRoundData = roundsData?.rounds.find((r) => r.roundNumber === viewingRound);

  return (
    <MainLayout>
      <div className="mb-6">
        <Link href="/tournaments" className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Powrót do turniejów
        </Link>
      </div>

      <div className="glass-panel rounded-3xl p-8 mb-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <Trophy className="w-48 h-48" />
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-4xl font-display font-bold text-foreground">{tournament.name}</h1>
              {isActive && <Badge variant="success">Aktywny</Badge>}
              {isDraft && <Badge variant="secondary">Szkic</Badge>}
              {isFinished && <Badge variant="outline">Zakończony</Badge>}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground mt-4">
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Format: <span className="text-foreground font-medium">{tournament.format === "pairs" ? "Pary" : tournament.format === "individual" ? "Indywidualny" : "Mieszany"}</span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Punktacja: <span className="text-foreground font-medium">{tournament.scoringMode === "imp_table" ? "IMP stołowe" : tournament.scoringMode === "rubber" ? "Robrowy" : tournament.scoringMode}</span>
              </div>
              <div className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-300 rounded-lg px-3 py-1.5" title="Wyniki liczone według zasad obowiązujących w chwili rozgrywki. Brak automatycznego przeliczania.">
                Zasady historyczne — bez przeliczania
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Struktura: <span className="text-foreground font-medium">{tournament.tableCount} stołów · {tournament.roundCount} rund · {tournament.dealsPerRound} rozdań/rundę</span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                {tournament.format === "individual"
                  ? <>Gracze: <span className={`font-medium ${tournament.players.length === tournament.tableCount * 4 ? "text-green-400" : "text-foreground"}`}>{tournament.players.length} / {tournament.tableCount * 4}</span></>
                  : <>Gracze: <span className="text-foreground font-medium">{assignedPlayers.length} przypisanych{unassignedPlayers.length > 0 && `, ${unassignedPlayers.length} bez stołu`}</span></>
                }
              </div>
              {isActive && (
                <div className="bg-primary/10 border border-primary/20 rounded-lg px-3 py-1.5">
                  Aktywna runda: <span className="text-primary font-bold">{currentRound} / {roundCount}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-4 shrink-0">
            <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 text-center min-w-[160px]">
              <div className="text-xs text-primary/80 font-medium uppercase tracking-wider mb-1">Kod Dołączenia</div>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono text-2xl font-bold text-primary tracking-widest">{tournament.joinCode}</span>
                <button onClick={copyJoinCode} className="text-primary hover:text-white transition-colors p-1 bg-primary/20 rounded hover:bg-primary">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex gap-2 flex-wrap justify-end">
              {isDraft && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={handleStartTournament}
                  isLoading={updateStatusMutation.isPending}
                >
                  <Play className="h-4 w-4 mr-2" />
                  Rozpocznij turniej
                </Button>
              )}
              {isActive && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={handleFinishTournament}
                  isLoading={updateStatusMutation.isPending}
                >
                  <Square className="h-4 w-4 mr-2" />
                  Zakończ turniej
                </Button>
              )}
              <Button variant="danger" size="sm" onClick={handleDeleteTournament} isLoading={deleteMutation.isPending}>
                <Trash2 className="h-4 w-4 mr-2" />
                Usuń turniej
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 p-1 bg-secondary/30 rounded-xl border border-white/5 w-fit flex-wrap">
        <button
          onClick={() => setActiveTab("tables")}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
            activeTab === "tables"
              ? "bg-primary text-white shadow-lg shadow-primary/20"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users className="h-4 w-4 mr-2 inline-block" />
          Stoły
        </button>
        <button
          onClick={() => setActiveTab("rounds")}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
            activeTab === "rounds"
              ? "bg-primary text-white shadow-lg shadow-primary/20"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <CalendarDays className="h-4 w-4 mr-2 inline-block" />
          Plan rund
        </button>
        {(isActive || isFinished) && (
          <button
            onClick={() => setActiveTab("results")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all relative ${
              activeTab === "results"
                ? "bg-primary text-white shadow-lg shadow-primary/20"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ClipboardList className="h-4 w-4 mr-2 inline-block" />
            Wyniki
            {resultsData && (
              <span className={`ml-1.5 text-xs px-1.5 py-0.5 rounded-full ${activeTab === "results" ? "bg-white/20" : "bg-primary/20 text-primary"}`}>
                {resultsData.progress.entered}/{resultsData.progress.total}
              </span>
            )}
          </button>
        )}
        {(isActive || isFinished) && tournament.scoringMode === "imp_table" && (
          <button
            onClick={() => setActiveTab("standings")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === "standings"
                ? "bg-primary text-white shadow-lg shadow-primary/20"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BarChart3 className="h-4 w-4 mr-2 inline-block" />
            {tr("td.tab.standings")}
          </button>
        )}
        {(isActive || isFinished) && (
          <button
            onClick={() => setActiveTab("stats")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === "stats"
                ? "bg-primary text-white shadow-lg shadow-primary/20"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BarChart3 className="h-4 w-4 mr-2 inline-block" />
            {tr("td.tab.stats")}
          </button>
        )}
        <button
          onClick={() => setActiveTab("export")}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
            activeTab === "export"
              ? "bg-primary text-white shadow-lg shadow-primary/20"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Download className="h-4 w-4 mr-2 inline-block" />
          {tr("td.tab.export")}
        </button>
      </div>

      {activeTab === "stats" && <TournamentStatsTab tournamentId={id} />}
      {activeTab === "export" && <TournamentExportTab tournamentId={id} joinCode={tournament.joinCode} />}

      {/* Stoły Tab */}
      {activeTab === "tables" && (
        <div className="space-y-8">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-display font-bold">
              {tournament.format === "individual" ? "Pula graczy" : "Stoły"}
            </h2>
            {isDraft && (
              <Button onClick={() => setIsAddPlayerOpen(true)}>
                <UserPlus className="h-4 w-4 mr-2" />
                Dodaj gracza
              </Button>
            )}
          </div>

          {(isActive || isFinished) && (
            <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 px-5 py-3 text-sm text-blue-300 flex items-center gap-2">
              <Play className="h-4 w-4 shrink-0" />
              {isActive ? "Turniej jest aktywny. Skład stołów jest zablokowany." : "Turniej zakończony. Skład stołów jest zablokowany."}
            </div>
          )}

          {tournament.format === "individual" ? (
            /* ── INDIVIDUAL format: show player pool ── */
            <div className="space-y-4">
              {isDraft && (() => {
                const ready = tournament.players.length === tournament.tableCount * 4;
                return (
                  <div className={`rounded-xl border px-5 py-4 flex items-start gap-3 text-sm ${ready ? "bg-green-500/10 border-green-500/20" : "bg-secondary/40 border-white/10"}`}>
                    <Users className={`h-4 w-4 shrink-0 mt-0.5 ${ready ? "text-green-400" : "text-muted-foreground"}`} />
                    <div>
                      <p className="font-medium text-foreground mb-0.5">
                        {tournament.players.length} / {tournament.tableCount * 4} graczy dodanych
                      </p>
                      <p className={ready ? "text-green-300" : "text-muted-foreground"}>
                        {ready
                          ? "Gotowe! Możesz rozpocząć turniej. Miejsca N/S/E/W zostaną losowo przydzielone."
                          : `Potrzeba jeszcze ${tournament.tableCount * 4 - tournament.players.length} graczy, aby rozpocząć.`}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
                {tournament.players.length === 0 ? (
                  <div className="px-6 py-10 text-center text-muted-foreground text-sm">
                    <Users className="h-8 w-8 mx-auto mb-3 opacity-30" />
                    Brak graczy. Kliknij "Dodaj gracza", aby dodać uczestników turnieju.
                  </div>
                ) : (
                  <div className="divide-y divide-white/5">
                    {tournament.players.map((tp, idx) => (
                      <div key={tp.id} className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-muted-foreground font-mono w-6 text-right">{idx + 1}.</span>
                          <div>
                            <div className="font-medium text-foreground text-sm">{tp.player?.fullName}</div>
                            {tp.player?.nickname && <div className="text-xs text-muted-foreground">{tp.player.nickname}</div>}
                          </div>
                        </div>
                        {isDraft && (
                          <button onClick={() => handleRemovePlayer(tp.playerId)} className="text-muted-foreground hover:text-destructive transition-colors p-1 rounded" title="Usuń z turnieju">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ── PAIRS format: show table cards ── */
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {tables.map((tableNum) => {
                  const tablePlayers = tournament.players.filter((p) => p.tableNumber === tableNum);
                  return (
                    <TableCard
                      key={tableNum}
                      tableNum={tableNum}
                      tableName={getTableName(tableNum)}
                      players={tablePlayers}
                      allPlayers={allPlayers ?? []}
                      onUpdateAssignment={handleUpdateAssignment}
                      onRemovePlayer={handleRemovePlayer}
                      onSaveName={handleSaveTableName}
                      isUpdating={updateTableNamesMutation.isPending}
                    />
                  );
                })}
              </div>

              {unassignedPlayers.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-semibold text-amber-400 flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      Bez przypisania ({unassignedPlayers.length})
                    </h3>
                    {isDraft && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleAutoAssign}
                        isLoading={updatePlayerMutation.isPending}
                      >
                        <Shuffle className="h-4 w-4 mr-2" />
                        Auto-rozsadź
                      </Button>
                    )}
                  </div>
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-2 text-xs text-amber-300 mb-3 flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    Kliknij <strong>„Przypisz"</strong> przy graczu, aby wybrać stół i stronę — lub użyj <strong>„Auto-rozsadź"</strong>, by system zrobił to za Ciebie.
                  </div>
                  <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
                    <div className="divide-y divide-white/5">
                      {unassignedPlayers.map((tp) => (
                        <div key={tp.id} className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors">
                          <div>
                            <div className="font-medium text-foreground text-sm">{tp.player?.fullName}</div>
                            {tp.player?.nickname && <div className="text-xs text-muted-foreground">{tp.player.nickname}</div>}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-primary border border-primary/30 hover:bg-primary/10 h-7 px-3 text-xs"
                              onClick={() => {
                                setAssigningPlayer({ playerId: tp.playerId, name: tp.player?.fullName ?? "" });
                                setAssignTable("");
                                setAssignSide("");
                              }}
                            >
                              <MapPin className="h-3 w-3 mr-1" />
                              Przypisz
                            </Button>
                            {isDraft && (
                              <button onClick={() => handleRemovePlayer(tp.playerId)} className="text-muted-foreground hover:text-destructive transition-colors p-1 rounded" title="Usuń z turnieju">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Plan Rund Tab */}
      {activeTab === "rounds" && (
        <div className="space-y-6">
          {isDraft && !roundsData && (
            <div className="glass-panel rounded-2xl p-12 text-center border border-white/10">
              <CalendarDays className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-bold text-foreground mb-2">Plan rund zostanie wygenerowany po starcie</h3>
              <p className="text-muted-foreground text-sm mb-6">
                {tournament.format === "individual"
                  ? `Dodaj ${tournament.tableCount * 4} graczy do puli, a następnie kliknij "Rozpocznij turniej". Miejsca N/S/E/W zostaną przydzielone automatycznie.`
                  : `Przypisz graczy do stołów, a następnie kliknij "Rozpocznij turniej".`}
              </p>
              <Button onClick={handleStartTournament} isLoading={updateStatusMutation.isPending}>
                <Play className="h-4 w-4 mr-2" />
                Rozpocznij turniej
              </Button>
            </div>
          )}

          {roundsData && roundsData.rounds.length > 0 && (
            <>
              {/* Round navigation */}
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-display font-bold">Plan rund</h2>
                <div className="flex items-center gap-2">
                  {isActive && (
                    <div className="text-sm text-muted-foreground mr-3">
                      Aktywna runda: <span className="text-primary font-bold">{currentRound}</span>
                    </div>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setViewingRound(Math.max(1, viewingRound - 1))}
                    disabled={viewingRound <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <div className="flex items-center gap-1 min-w-[100px] justify-center">
                    {roundsData.rounds.map((r) => (
                      <button
                        key={r.roundNumber}
                        onClick={() => setViewingRound(r.roundNumber)}
                        className={`h-8 w-8 rounded-lg text-sm font-medium transition-all ${
                          r.roundNumber === viewingRound
                            ? "bg-primary text-white"
                            : r.roundNumber === currentRound && isActive
                            ? "bg-primary/20 text-primary border border-primary/30"
                            : "bg-secondary/50 text-muted-foreground hover:text-foreground border border-white/5"
                        }`}
                      >
                        {r.roundNumber}
                      </button>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setViewingRound(Math.min(roundCount, viewingRound + 1))}
                    disabled={viewingRound >= roundCount}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-primary/20 flex items-center justify-center border border-primary/30">
                    <span className="font-bold text-primary">{viewingRound}</span>
                  </div>
                  <div>
                    <div className="font-bold text-foreground">Runda {viewingRound}</div>
                    {isActive && viewingRound === currentRound && (
                      <div className="text-xs text-green-400">● Trwa teraz</div>
                    )}
                  </div>
                </div>
                {isActive && viewingRound !== currentRound && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleSetRound(viewingRound)}
                    isLoading={updateRoundMutation.isPending}
                  >
                    Ustaw jako aktywną
                  </Button>
                )}
              </div>

              {currentRoundData && (
                <RoundPlanView round={currentRoundData} tableNames={localTableNames} isIndividual={roundsData?.format === "individual" || tournament.format === "individual"} />
              )}
            </>
          )}

          {/* Show plan even for draft if there are players */}
          {roundsData && roundsData.rounds.length === 0 && (
            <div className="glass-panel rounded-2xl p-10 text-center text-muted-foreground border border-white/10">
              Brak danych planu rund.
            </div>
          )}
        </div>
      )}

      {/* Wyniki Tab */}
      {activeTab === "results" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-display font-bold">Wpisane wyniki</h2>
            {resultsData && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle2 className={`h-4 w-4 ${resultsData.progress.entered === resultsData.progress.total ? "text-green-400" : "text-muted-foreground"}`} />
                <span>
                  Wpisano <span className="font-bold text-foreground">{resultsData.progress.entered}</span> z <span className="font-bold text-foreground">{resultsData.progress.total}</span> rozdań
                </span>
              </div>
            )}
          </div>

          {!resultsData || resultsData.results.length === 0 ? (
            <div className="glass-panel rounded-2xl p-12 text-center border border-white/10">
              <ClipboardList className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-40" />
              <h3 className="text-lg font-bold text-foreground mb-2">Brak wpisanych wyników</h3>
              <p className="text-muted-foreground text-sm">
                Gracze mogą wpisywać wyniki na widoku stołu (kod: <span className="font-mono font-bold text-primary">{tournament.joinCode}</span>).
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {Array.from(
                resultsData.results.reduce((acc, r) => {
                  const key = r.roundNumber;
                  if (!acc.has(key)) acc.set(key, []);
                  acc.get(key)!.push(r);
                  return acc;
                }, new Map<number, BoardResult[]>()),
              )
                .sort(([a], [b]) => a - b)
                .map(([roundNum, roundResults]) => (
                  <div key={roundNum} className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
                    <div className="px-5 py-3 bg-secondary/40 border-b border-white/5 flex items-center gap-3">
                      <div className="h-7 w-7 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
                        <span className="font-mono font-bold text-primary text-xs">{roundNum}</span>
                      </div>
                      <span className="font-semibold text-foreground">Runda {roundNum}</span>
                      <span className="text-xs text-muted-foreground">{roundResults.length} wyników</span>
                    </div>
                    <div className="divide-y divide-white/5">
                      {roundResults
                        .sort((a, b) => a.tableNumber - b.tableNumber || a.absoluteBoardNumber - b.absoluteBoardNumber)
                        .map((r) => {
                          const label = contractLabel(
                            r.level,
                            r.suit as Suit,
                            r.doubled as Doubled,
                            r.declarer as Direction,
                          );
                          const resultText = r.result >= 0
                            ? r.result === 0 ? "dokładnie" : `+${r.result}`
                            : `${r.result}`;
                          return (
                            <div key={r.id} className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors text-sm gap-4">
                              <div className="flex items-center gap-3 flex-wrap">
                                <span className="text-xs text-muted-foreground font-mono w-16">
                                  St. {r.tableNumber} / #{r.absoluteBoardNumber}
                                </span>
                                <span className="font-mono font-bold text-primary">{label}</span>
                                <span className="text-xs text-muted-foreground">{resultText}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`font-mono font-bold text-sm ${r.nsScore >= 0 ? "text-blue-400" : "text-orange-400"}`}>
                                  {nsScoreLabel(r.nsScore)}
                                </span>
                                {tournament.scoringMode === "imp_table" && (() => {
                                  const imp = calculateTableImps(r.nsScore, -r.nsScore);
                                  return (
                                    <span className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                                      imp > 0 ? "bg-blue-500/15 text-blue-300"
                                        : imp < 0 ? "bg-orange-500/15 text-orange-300"
                                        : "bg-secondary text-muted-foreground"
                                    }`}>
                                      {impLabel(imp)}
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Ranking Tab */}
      {activeTab === "standings" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-display font-bold">Ranking</h2>
              {isFinished && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
                  <Trophy className="h-3.5 w-3.5" />
                  Wyniki finalne
                </span>
              )}
              {isActive && (
                <span className="text-xs text-muted-foreground">Odświeżanie co 15 sek.</span>
              )}
            </div>
          </div>

          {!standingsData || standingsData.standings.length === 0 ? (
            <div className="glass-panel rounded-2xl p-12 text-center border border-white/10">
              <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-40" />
              <h3 className="text-lg font-bold text-foreground mb-2">Brak danych rankingowych</h3>
              <p className="text-muted-foreground text-sm">
                Ranking pojawi się po wpisaniu pierwszych wyników.
              </p>
            </div>
          ) : (
            <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-secondary/40">
                    <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-12">#</th>
                    {standingsData.format !== "individual" && (
                      <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-20">Stolik</th>
                    )}
                    {standingsData.format !== "individual" && (
                      <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-16">Strona</th>
                    )}
                    <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Gracze</th>
                    <th className="px-3 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">IMP</th>
                    <th className="px-3 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider pr-5">Rozdania</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {standingsData.standings.map((entry: StandingEntry, idx) => {
                    const isTopThree = entry.rank <= 3;
                    const medalColors = ["text-amber-400", "text-slate-300", "text-amber-600"];
                    return (
                      <tr
                        key={entry.pairId}
                        className={`hover:bg-white/[0.02] transition-colors ${idx === 0 ? "bg-amber-500/5" : ""}`}
                      >
                        <td className="px-5 py-3.5">
                          {isTopThree ? (
                            <Medal className={`h-4 w-4 ${medalColors[entry.rank - 1]}`} />
                          ) : (
                            <span className="font-mono text-muted-foreground text-xs">{entry.rank}</span>
                          )}
                        </td>
                        {standingsData.format !== "individual" && (
                          <td className="px-3 py-3.5">
                            <span className="text-xs text-muted-foreground font-mono">St. {entry.homeTable}</span>
                          </td>
                        )}
                        {standingsData.format !== "individual" && (
                          <td className="px-3 py-3.5">
                            <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                              entry.side === "NS"
                                ? "bg-blue-500/15 text-blue-300"
                                : "bg-orange-500/15 text-orange-300"
                            }`}>
                              {entry.side}
                            </span>
                          </td>
                        )}
                        <td className="px-3 py-3.5">
                          <div className="flex flex-col gap-0.5">
                            {entry.players.map((p, pi) => (
                              <span key={pi} className="text-foreground font-medium">
                                {p.fullName}
                                {p.nickname && <span className="text-muted-foreground font-normal"> ({p.nickname})</span>}
                              </span>
                            ))}
                            {entry.players.length === 0 && (
                              <span className="text-muted-foreground text-xs italic">Brak przypisanych graczy</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <span className={`font-mono font-bold text-base ${
                            entry.totalImps > 0 ? "text-green-400" :
                            entry.totalImps < 0 ? "text-red-400" : "text-muted-foreground"
                          }`}>
                            {entry.totalImps > 0 ? `+${entry.totalImps}` : entry.totalImps}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-right pr-5">
                          <span className="text-xs text-muted-foreground font-mono">{entry.boardsPlayed}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Dialog
        isOpen={isAddPlayerOpen}
        onClose={() => { setIsAddPlayerOpen(false); form.reset(); }}
        title={tournament.format === "individual" ? "Dodaj gracza do turnieju" : "Przypisz gracza do turnieju"}
      >
        <form onSubmit={form.handleSubmit(onAddPlayer)} className="space-y-6 mt-4">
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Wybierz gracza z bazy</label>
              <Select
                {...form.register("playerId")}
                error={form.formState.errors.playerId?.message}
                options={[
                  { label: "--- Wybierz ---", value: "" },
                  ...availablePlayers.map((p) => ({
                    label: p.fullName + (p.nickname ? ` (${p.nickname})` : ""),
                    value: p.id,
                  })),
                ]}
              />
              {availablePlayers.length === 0 && (
                <p className="text-xs text-muted-foreground mt-2">Wszyscy gracze z bazy są już w turnieju lub baza jest pusta.</p>
              )}
            </div>

            {tournament.format === "individual" ? (
              <div className="rounded-lg px-4 py-3 bg-primary/10 border border-primary/20 text-xs text-primary/80">
                W turnieju indywidualnym miejsca (N/S/E/W) i stoły zostaną losowo przydzielone przez system przy starcie.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/5">
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Stół (opcja)</label>
                    <Select
                      {...form.register("tableNumber")}
                      options={[
                        { label: "— brak —", value: "" },
                        ...tables.map((n) => ({ label: getTableName(n), value: String(n) })),
                      ]}
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-foreground mb-1.5 block">Strona (opcja)</label>
                    <Select
                      {...form.register("side")}
                      options={[
                        { label: "—", value: "" },
                        { label: "NS", value: "NS" },
                        { label: "EW", value: "EW" },
                      ]}
                    />
                  </div>
                </div>

                {selectedTable && (
                  <div className="text-xs rounded-lg px-3 py-2 bg-secondary/50 border border-white/5 space-y-1">
                    {tableIsFull ? (
                      <p className="text-destructive font-medium">Ten stół jest pełny (4/4 graczy). Wybierz inny stół.</p>
                    ) : (
                      <>
                        <p className="text-muted-foreground">
                          {getTableName(Number(selectedTable))}: <span className={playersAtSelectedTable.length >= 3 ? "text-amber-400" : "text-foreground"}>{playersAtSelectedTable.length}/4 graczy</span>
                        </p>
                        {sideIsFull && (
                          <p className="text-destructive font-medium">Strona {selectedSide} jest już zajęta (2/2). Wybierz drugą stronę.</p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button type="button" variant="ghost" onClick={() => { setIsAddPlayerOpen(false); form.reset(); }}>Anuluj</Button>
            <Button
              type="submit"
              isLoading={addPlayerMutation.isPending}
              disabled={availablePlayers.length === 0 || (tournament.format !== "individual" && (tableIsFull || sideIsFull))}
            >
              Dodaj
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Assign player to table dialog */}
      <Dialog
        isOpen={!!assigningPlayer}
        onClose={() => setAssigningPlayer(null)}
        title={`Przypisz gracza do stołu`}
        description={assigningPlayer?.name ?? ""}
      >
        {assigningPlayer && tournament && (() => {
          const atTable = assignTable ? tournament.players.filter((p) => p.tableNumber === Number(assignTable)) : [];
          const atSide = assignSide ? atTable.filter((p) => p.side === assignSide) : [];
          const tblFull = atTable.length >= 4;
          const sideFull = !!assignSide && atSide.length >= 2;
          return (
            <div className="space-y-5 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-foreground mb-1.5 block">Stół</label>
                  <select
                    value={assignTable}
                    onChange={(e) => { setAssignTable(e.target.value); setAssignSide(""); }}
                    className="w-full rounded-xl bg-secondary/60 border border-white/10 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="">— wybierz —</option>
                    {tables.map((n) => {
                      const seated = tournament.players.filter((p) => p.tableNumber === n).length;
                      return (
                        <option key={n} value={n} disabled={seated >= 4}>
                          {getTableName(n)} ({seated}/4)
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-medium text-foreground mb-1.5 block">Strona</label>
                  <select
                    value={assignSide}
                    onChange={(e) => setAssignSide(e.target.value)}
                    disabled={!assignTable || tblFull}
                    className="w-full rounded-xl bg-secondary/60 border border-white/10 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-40"
                  >
                    <option value="">— wybierz —</option>
                    {["NS", "EW"].map((s) => {
                      const cnt = assignTable ? tournament.players.filter((p) => p.tableNumber === Number(assignTable) && p.side === s).length : 0;
                      return (
                        <option key={s} value={s} disabled={cnt >= 2}>
                          {s} ({cnt}/2)
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {assignTable && tblFull && (
                <p className="text-xs text-destructive">Ten stół jest pełny (4/4). Wybierz inny.</p>
              )}
              {assignTable && assignSide && sideFull && (
                <p className="text-xs text-destructive">Strona {assignSide} jest już pełna (2/2). Wybierz drugą stronę.</p>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onClick={() => setAssigningPlayer(null)}>Anuluj</Button>
                <Button
                  disabled={!assignTable || !assignSide || tblFull || sideFull}
                  isLoading={updatePlayerMutation.isPending}
                  onClick={() => {
                    handleUpdateAssignment(assigningPlayer.playerId, Number(assignTable), assignSide);
                    setAssigningPlayer(null);
                  }}
                >
                  <Check className="h-4 w-4 mr-2" />
                  Zapisz miejsce
                </Button>
              </div>
            </div>
          );
        })()}
      </Dialog>
    </MainLayout>
  );
}
