import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetPlayers, useAddTournamentPlayer, useRemoveTournamentPlayer, useUpdateTournamentPlayer } from "@workspace/api-client-react";
import type { TournamentPlayer } from "@workspace/api-client-react";
import { UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiErrorMessage, invalidateDuplicate } from "./duplicate-utils";

/** Draft roster and, for pair events, fixed partnership assignment. */
export function RosterPanel({ tournamentId, players, format, tableCount }: {
  tournamentId: string;
  players: TournamentPlayer[];
  format: string;
  tableCount: number;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: allPlayers, isLoading } = useGetPlayers();
  const add = useAddTournamentPlayer();
  const remove = useRemoveTournamentPlayer();
  const update = useUpdateTournamentPlayer();
  const [pick, setPick] = useState("");
  const required = tableCount * 4;
  const full = players.length >= required;
  const pairSlots: Array<{ tableNumber: number; side: "NS" | "EW" }> = Array.from(
    { length: tableCount * 2 },
    (_, i) => ({ tableNumber: Math.floor(i / 2) + 1, side: i % 2 === 0 ? "NS" : "EW" }),
  );

  const available = (allPlayers ?? []).filter((p) => !players.some((tp) => tp.playerId === p.id));

  const handleAdd = () => {
    if (!pick) return;
    add.mutate(
      { id: tournamentId, data: { playerId: pick } },
      {
        onSuccess: () => { invalidateDuplicate(qc, tournamentId); setPick(""); },
        onError: (e) => toast({ title: apiErrorMessage(e, "Nie udało się dodać gracza"), variant: "destructive" }),
      },
    );
  };
  const handleRemove = (playerId: string, label: string) => {
    if (!confirm(`Usunąć ${label} z turnieju?`)) return;
    remove.mutate(
      { id: tournamentId, playerId },
      {
        onSuccess: () => invalidateDuplicate(qc, tournamentId),
        onError: (e) => toast({ title: apiErrorMessage(e, "Nie udało się usunąć gracza"), variant: "destructive" }),
      },
    );
  };
  const assignToPair = (playerId: string, tableNumber: number, side: "NS" | "EW") => {
    update.mutate(
      { id: tournamentId, playerId, data: { tableNumber, side } },
      {
        onSuccess: () => invalidateDuplicate(qc, tournamentId),
        onError: (e) => toast({ title: apiErrorMessage(e, "Nie udało się przypisać gracza do pary"), variant: "destructive" }),
      },
    );
  };
  const clearPair = (playerId: string) => {
    update.mutate(
      { id: tournamentId, playerId, data: { tableNumber: null, side: null } },
      {
        onSuccess: () => invalidateDuplicate(qc, tournamentId),
        onError: (e) => toast({ title: apiErrorMessage(e, "Nie udało się usunąć przypisania"), variant: "destructive" }),
      },
    );
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4" data-testid="panel-roster">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-lg font-display font-bold">Skład turnieju</h3>
          <p className="text-xs text-muted-foreground">
            Potrzeba dokładnie {required} graczy. {format === "pairs"
              ? "Przypisz ich po dwóch do stałych par NS i EW."
              : "Miejsca przy stołach przydziela schemat Whist po starcie."} Gracze mogą też dołączyć sami kodem.
          </p>
        </div>
        <span className={`font-mono text-sm px-3 py-1 rounded-lg border ${full ? "text-green-400 border-green-500/30 bg-green-500/10" : "text-yellow-300 border-yellow-500/30 bg-yellow-500/5"}`} data-testid="text-roster-count">{players.length}/{required}</span>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {Array.from({ length: Math.max(required, players.length) }, (_, i) => {
          const tp = players[i];
          return tp ? (
            <div key={tp.playerId} className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 bg-primary/10 border border-primary/20 text-sm">
              <span className="truncate font-medium">{tp.player?.fullName ?? "Gracz"}</span>
              <button onClick={() => handleRemove(tp.playerId, tp.player?.fullName ?? "gracza")} className="text-muted-foreground hover:text-destructive p-0.5" title="Usuń" data-testid={`button-remove-player-${tp.playerId}`}><X className="h-3.5 w-3.5" /></button>
            </div>
          ) : (
            <div key={`empty-${i}`} className="rounded-lg px-3 py-2 border border-dashed border-white/10 text-xs italic text-muted-foreground">wolne miejsce</div>
          );
        })}
      </div>
      {format === "pairs" && (
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div>
            <h4 className="font-semibold">Stałe pary</h4>
            <p className="text-xs text-muted-foreground mt-1">Wybierz po dwóch graczy dla każdej pary. Pary NS zostają przy swoim stole, a pary EW przesuwają się według Mitchella.</p>
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {pairSlots.map(({ tableNumber, side }) => {
              const members = players.filter((p) => p.tableNumber === tableNumber && p.side === side);
              return (
                <div key={`${tableNumber}-${side}`} className="rounded-xl border border-white/10 bg-secondary/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Stół {tableNumber} · Para {side}</span>
                    <span className={`text-xs ${members.length === 2 ? "text-green-400" : "text-muted-foreground"}`}>{members.length}/2</span>
                  </div>
                  {members.map((member) => (
                    <div key={member.playerId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">{member.player?.fullName ?? "Gracz"}</span>
                      <button type="button" onClick={() => clearPair(member.playerId)} className="text-muted-foreground hover:text-destructive" aria-label={`Usuń ${member.player?.fullName ?? "gracza"} z pary`}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  {members.length < 2 && (
                    <Select
                      value=""
                      onChange={(e) => e.target.value && assignToPair(e.target.value, tableNumber, side)}
                      options={[
                        { label: members.length ? "Wybierz drugiego gracza" : "Wybierz gracza", value: "" },
                        ...players
                          .filter((p) => !members.some((member) => member.playerId === p.playerId))
                          .map((p) => ({ label: p.player?.fullName ?? "Gracz", value: p.playerId })),
                      ]}
                      disabled={players.length === 0 || update.isPending}
                      aria-label={`Wybierz gracza do pary ${side} przy stole ${tableNumber}`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!full && (
        <div className="flex gap-2 items-start">
          <Select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            options={[{ label: isLoading ? "Wczytywanie…" : available.length ? "Wybierz gracza z listy" : "Brak wolnych graczy", value: "" }, ...available.map((p) => ({ label: p.nickname ? `${p.fullName} (${p.nickname})` : p.fullName, value: p.id }))]}
            data-testid="select-roster-player"
          />
          <Button onClick={handleAdd} disabled={!pick} isLoading={add.isPending} data-testid="button-add-player"><UserPlus className="h-4 w-4 mr-2" />Dodaj</Button>
        </div>
      )}
    </div>
  );
}
