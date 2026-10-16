import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetPlayers, useAddTournamentPlayer, useRemoveTournamentPlayer } from "@workspace/api-client-react";
import type { TournamentPlayer } from "@workspace/api-client-react";
import { UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiErrorMessage, invalidateDuplicate } from "./duplicate-utils";

const REQUIRED = 8;

/** Draft roster for the organizer: exactly 8 players, picked from the club list. */
export function RosterPanel({ tournamentId, players }: { tournamentId: string; players: TournamentPlayer[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: allPlayers, isLoading } = useGetPlayers();
  const add = useAddTournamentPlayer();
  const remove = useRemoveTournamentPlayer();
  const [pick, setPick] = useState("");

  const available = (allPlayers ?? []).filter((p) => !players.some((tp) => tp.playerId === p.id));
  const full = players.length >= REQUIRED;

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

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4" data-testid="panel-roster">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-lg font-display font-bold">Skład turnieju</h3>
          <p className="text-xs text-muted-foreground">Potrzeba dokładnie {REQUIRED} graczy. Miejsca przy stołach przydziela schemat Whist po starcie. Gracze mogą też dołączyć sami kodem.</p>
        </div>
        <span className={`font-mono text-sm px-3 py-1 rounded-lg border ${full ? "text-green-400 border-green-500/30 bg-green-500/10" : "text-yellow-300 border-yellow-500/30 bg-yellow-500/5"}`} data-testid="text-roster-count">{players.length}/{REQUIRED}</span>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {Array.from({ length: Math.max(REQUIRED, players.length) }, (_, i) => {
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
