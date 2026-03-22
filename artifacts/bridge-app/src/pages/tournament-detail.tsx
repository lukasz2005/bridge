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
  getGetTournamentQueryKey,
} from "@workspace/api-client-react";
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

  const getPlayerById = (playerId: string) =>
    allPlayers.find((p) => p.id === playerId);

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
        <SideColumn
          label="NS"
          players={nsPlayers}
          canAdd={nsPlayers.length < 2 && !isFull}
          tableNum={tableNum}
          allPlayers={allPlayers}
          onUpdateAssignment={onUpdateAssignment}
          onRemovePlayer={onRemovePlayer}
        />
        <SideColumn
          label="EW"
          players={ewPlayers}
          canAdd={ewPlayers.length < 2 && !isFull}
          tableNum={tableNum}
          allPlayers={allPlayers}
          onUpdateAssignment={onUpdateAssignment}
          onRemovePlayer={onRemovePlayer}
        />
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
      <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">
        {label}
      </div>
      {[0, 1].map((seat) => {
        const p = players[seat];
        return (
          <div
            key={seat}
            className={`rounded-lg px-3 py-2 text-sm min-h-[38px] flex items-center justify-between gap-2 ${
              p ? "bg-primary/10 border border-primary/20" : "bg-secondary/30 border border-white/5 border-dashed"
            }`}
          >
            {p ? (
              <>
                <div>
                  <div className="font-medium text-foreground leading-tight">{p.player?.fullName ?? "—"}</div>
                  {p.player?.nickname && (
                    <div className="text-xs text-muted-foreground">{p.player.nickname}</div>
                  )}
                </div>
                <button
                  onClick={() => onRemovePlayer(p.playerId)}
                  className="text-muted-foreground hover:text-destructive transition-colors shrink-0 p-0.5 rounded"
                  title="Usuń z turnieju"
                >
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

export default function TournamentDetail() {
  const [, params] = useRoute("/tournaments/:id");
  const id = params?.id || "";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: tournament, isLoading } = useGetTournament(id);
  const { data: allPlayers } = useGetPlayers();

  const deleteMutation = useDeleteTournament();
  const addPlayerMutation = useAddTournamentPlayer();
  const updatePlayerMutation = useUpdateTournamentPlayer();
  const removePlayerMutation = useRemoveTournamentPlayer();
  const updateTableNamesMutation = useUpdateTableNames();

  const [isAddPlayerOpen, setIsAddPlayerOpen] = useState(false);
  const [localTableNames, setLocalTableNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (tournament?.tableNames) {
      setLocalTableNames(tournament.tableNames);
    }
  }, [tournament?.tableNames]);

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
        },
        onError: () => {
          toast({ title: "Błąd zapisu nazwy", variant: "destructive" });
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
        onError: (err: any) => {
          const msg = err?.response?.data?.error || err?.message || "Błąd podczas dodawania gracza";
          toast({ title: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleUpdateAssignment = (
    playerId: string,
    tableNumber: number | null,
    side: string | null,
  ) => {
    updatePlayerMutation.mutate(
      { id, playerId, data: { tableNumber, side } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          toast({ title: "Zaktualizowano przypisanie" });
        },
        onError: (err: any) => {
          const msg = err?.response?.data?.error || err?.message || "Błąd podczas aktualizacji";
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

  const handleDeleteTournament = () => {
    if (
      confirm("Czy na pewno chcesz usunąć ten turniej? Tej operacji nie można cofnąć.")
    ) {
      deleteMutation.mutate(
        { id },
        {
          onSuccess: () => {
            window.location.href = "/tournaments";
          },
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

  const availablePlayers =
    allPlayers?.filter((p) => !tournament.players.some((tp) => tp.playerId === p.id)) || [];

  const assignedPlayers = tournament.players.filter((p) => p.tableNumber != null);
  const unassignedPlayers = tournament.players.filter((p) => p.tableNumber == null);

  const tables = Array.from({ length: tournament.tableCount }, (_, i) => i + 1);

  const selectedTable = form.watch("tableNumber");
  const selectedSide = form.watch("side");

  const playersAtSelectedTable = selectedTable
    ? tournament.players.filter((p) => p.tableNumber === Number(selectedTable))
    : [];
  const playersAtSelectedSide = selectedSide
    ? playersAtSelectedTable.filter((p) => p.side === selectedSide)
    : [];

  const tableIsFull = playersAtSelectedTable.length >= 4;
  const sideIsFull = !!selectedSide && playersAtSelectedSide.length >= 2;

  return (
    <MainLayout>
      <div className="mb-6">
        <Link
          href="/tournaments"
          className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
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
              <h1 className="text-4xl font-display font-bold text-foreground">
                {tournament.name}
              </h1>
              {tournament.status === "active" ? (
                <Badge variant="success">Aktywny</Badge>
              ) : (
                <Badge variant="secondary">Szkic</Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground mt-4">
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Format:{" "}
                <span className="text-foreground font-medium">
                  {tournament.format === "pairs" ? "Pary" : tournament.format}
                </span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Punktacja:{" "}
                <span className="text-foreground font-medium">
                  {tournament.scoringMode === "imp_table" ? "IMP stołowe" : "Maxy"}
                </span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Struktura:{" "}
                <span className="text-foreground font-medium">
                  {tournament.tableCount} stołów, {tournament.roundCount} rund
                </span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Gracze:{" "}
                <span className="text-foreground font-medium">
                  {assignedPlayers.length} przypisanych
                  {unassignedPlayers.length > 0 && `, ${unassignedPlayers.length} bez stołu`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-4 shrink-0">
            <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 text-center min-w-[160px]">
              <div className="text-xs text-primary/80 font-medium uppercase tracking-wider mb-1">
                Kod Dołączenia
              </div>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono text-2xl font-bold text-primary tracking-widest">
                  {tournament.joinCode}
                </span>
                <button
                  onClick={copyJoinCode}
                  className="text-primary hover:text-white transition-colors p-1 bg-primary/20 rounded hover:bg-primary"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={handleDeleteTournament}
              isLoading={deleteMutation.isPending}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Usuń turniej
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-display font-bold">Stoły</h2>
          <Button onClick={() => setIsAddPlayerOpen(true)}>
            <UserPlus className="h-4 w-4 mr-2" />
            Dodaj gracza
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {tables.map((tableNum) => {
            const tablePlayers = tournament.players.filter(
              (p) => p.tableNumber === tableNum,
            );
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
            <h3 className="text-lg font-semibold text-muted-foreground mb-3 flex items-center gap-2">
              <Users className="h-4 w-4" />
              Bez przypisania ({unassignedPlayers.length})
            </h3>
            <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
              <div className="divide-y divide-white/5">
                {unassignedPlayers.map((tp) => (
                  <div
                    key={tp.id}
                    className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors"
                  >
                    <div>
                      <div className="font-medium text-foreground text-sm">
                        {tp.player?.fullName}
                      </div>
                      {tp.player?.nickname && (
                        <div className="text-xs text-muted-foreground">{tp.player.nickname}</div>
                      )}
                    </div>
                    <button
                      onClick={() => handleRemovePlayer(tp.playerId)}
                      className="text-muted-foreground hover:text-destructive transition-colors p-1 rounded"
                      title="Usuń z turnieju"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <Dialog
        isOpen={isAddPlayerOpen}
        onClose={() => { setIsAddPlayerOpen(false); form.reset(); }}
        title="Przypisz gracza do turnieju"
      >
        <form onSubmit={form.handleSubmit(onAddPlayer)} className="space-y-6 mt-4">
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">
                Wybierz gracza z bazy
              </label>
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
                <p className="text-xs text-muted-foreground mt-2">
                  Wszyscy gracze z bazy są już w turnieju lub baza jest pusta.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/5">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">
                  Stół (opcja)
                </label>
                <Select
                  {...form.register("tableNumber")}
                  options={[
                    { label: "— brak —", value: "" },
                    ...tables.map((n) => ({
                      label: getTableName(n),
                      value: String(n),
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">
                  Strona (opcja)
                </label>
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
                  <p className="text-destructive font-medium">
                    Ten stół jest pełny (4/4 graczy). Wybierz inny stół.
                  </p>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      {getTableName(Number(selectedTable))}:{" "}
                      <span className={playersAtSelectedTable.length >= 3 ? "text-amber-400" : "text-foreground"}>
                        {playersAtSelectedTable.length}/4 graczy
                      </span>
                    </p>
                    {sideIsFull && (
                      <p className="text-destructive font-medium">
                        Strona {selectedSide} jest już zajęta (2/2). Wybierz drugą stronę.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button
              type="button"
              variant="ghost"
              onClick={() => { setIsAddPlayerOpen(false); form.reset(); }}
            >
              Anuluj
            </Button>
            <Button
              type="submit"
              isLoading={addPlayerMutation.isPending}
              disabled={availablePlayers.length === 0 || tableIsFull || sideIsFull}
            >
              Dodaj
            </Button>
          </div>
        </form>
      </Dialog>
    </MainLayout>
  );
}
