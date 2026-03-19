import { useState } from "react";
import { useRoute } from "wouter";
import { 
  useGetTournament, 
  useDeleteTournament, 
  useGetPlayers,
  useAddTournamentPlayer,
  useUpdateTournamentPlayer,
  useRemoveTournamentPlayer,
  getGetTournamentQueryKey 
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Trash2, ArrowLeft, UserPlus, Settings2, Trophy } from "lucide-react";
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

  const [isAddPlayerOpen, setIsAddPlayerOpen] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);

  const form = useForm<AddPlayerForm>({
    resolver: zodResolver(addPlayerSchema),
  });

  const onAddPlayer = (data: AddPlayerForm) => {
    addPlayerMutation.mutate(
      { id, data: { playerId: data.playerId, tableNumber: data.tableNumber || undefined, side: data.side || undefined } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          setIsAddPlayerOpen(false);
          form.reset();
          toast({ title: "Dodano gracza" });
        }
      }
    );
  };

  const handleUpdateAssignment = (playerId: string, tableNumber: number | null, side: string | null) => {
    updatePlayerMutation.mutate(
      { id, playerId, data: { tableNumber, side } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
          setEditingPlayerId(null);
          toast({ title: "Zaktualizowano przypisanie" });
        }
      }
    );
  };

  const handleRemovePlayer = (playerId: string) => {
    if(confirm("Na pewno usunąć tego gracza z turnieju?")) {
      removePlayerMutation.mutate(
        { id, playerId },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(id) });
            toast({ title: "Usunięto gracza" });
          }
        }
      );
    }
  };

  const handleDeleteTournament = () => {
    if(confirm("Czy na pewno chcesz usunąć ten turniej? Tej operacji nie można cofnąć.")) {
      deleteMutation.mutate({ id }, {
        onSuccess: () => {
          window.location.href = "/tournaments";
        }
      });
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

  // Filter out players already in tournament
  const availablePlayers = allPlayers?.filter(
    p => !tournament.players.some(tp => tp.playerId === p.id)
  ) || [];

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
              {tournament.status === "active" ? <Badge variant="success">Aktywny</Badge> : <Badge variant="secondary">Szkic</Badge>}
            </div>
            
            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground mt-4">
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Format: <span className="text-foreground font-medium">{tournament.format === 'pairs' ? 'Pary' : tournament.format}</span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Punktacja: <span className="text-foreground font-medium">{tournament.scoringMode === 'imp_table' ? 'IMP stołowe' : 'Maxy'}</span>
              </div>
              <div className="bg-secondary/50 rounded-lg px-3 py-1.5 border border-white/5">
                Struktura: <span className="text-foreground font-medium">{tournament.tableCount} stołów, {tournament.roundCount} rund</span>
              </div>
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
            <Button variant="danger" size="sm" onClick={handleDeleteTournament} isLoading={deleteMutation.isPending}>
              <Trash2 className="h-4 w-4 mr-2" />
              Usuń turniej
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-display font-bold">Gracze ({tournament.players.length})</h2>
          <Button onClick={() => setIsAddPlayerOpen(true)}>
            <UserPlus className="h-4 w-4 mr-2" />
            Dodaj gracza
          </Button>
        </div>

        <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
          {tournament.players.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground">
              Brak przypisanych graczy. Dodaj ich, aby rozpocząć.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-secondary/50 text-muted-foreground">
                  <tr>
                    <th className="px-6 py-4 font-medium border-b border-white/5">Gracz</th>
                    <th className="px-6 py-4 font-medium border-b border-white/5">Stół</th>
                    <th className="px-6 py-4 font-medium border-b border-white/5">Strona</th>
                    <th className="px-6 py-4 font-medium border-b border-white/5 text-right">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {tournament.players.map((tp) => {
                    const isEditing = editingPlayerId === tp.playerId;
                    
                    return (
                      <tr key={tp.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-medium text-foreground">{tp.player?.fullName}</div>
                          {tp.player?.nickname && <div className="text-xs text-muted-foreground">{tp.player.nickname}</div>}
                        </td>
                        <td className="px-6 py-4">
                          {isEditing ? (
                            <Input 
                              type="number" 
                              className="h-8 w-20 px-2" 
                              defaultValue={tp.tableNumber || ""}
                              id={`table-${tp.playerId}`}
                            />
                          ) : (
                            tp.tableNumber ? <Badge variant="outline">Stół {tp.tableNumber}</Badge> : <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {isEditing ? (
                            <Select 
                              className="h-8 w-24 px-2"
                              defaultValue={tp.side || ""}
                              id={`side-${tp.playerId}`}
                              options={[
                                { label: "-", value: "" },
                                { label: "NS", value: "NS" },
                                { label: "EW", value: "EW" }
                              ]}
                            />
                          ) : (
                            tp.side ? <Badge variant="secondary">{tp.side}</Badge> : <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {isEditing ? (
                            <div className="flex items-center justify-end gap-2">
                              <Button 
                                size="sm" 
                                variant="ghost" 
                                onClick={() => setEditingPlayerId(null)}
                              >
                                Anuluj
                              </Button>
                              <Button 
                                size="sm" 
                                onClick={() => {
                                  const tableVal = (document.getElementById(`table-${tp.playerId}`) as HTMLInputElement).value;
                                  const sideVal = (document.getElementById(`side-${tp.playerId}`) as HTMLSelectElement).value;
                                  handleUpdateAssignment(
                                    tp.playerId, 
                                    tableVal ? parseInt(tableVal) : null, 
                                    sideVal || null
                                  );
                                }}
                              >
                                Zapisz
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-2">
                              <Button size="sm" variant="ghost" onClick={() => setEditingPlayerId(tp.playerId)}>
                                <Settings2 className="h-4 w-4" />
                              </Button>
                              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleRemovePlayer(tp.playerId)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Dialog
        isOpen={isAddPlayerOpen}
        onClose={() => setIsAddPlayerOpen(false)}
        title="Przypisz gracza"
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
                  ...availablePlayers.map(p => ({ label: p.fullName + (p.nickname ? ` (${p.nickname})` : ''), value: p.id }))
                ]}
              />
              {availablePlayers.length === 0 && (
                <p className="text-xs text-muted-foreground mt-2">Wszyscy gracze z bazy są już w turnieju lub baza jest pusta.</p>
              )}
            </div>
            
            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/5">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Numer stołu (opcja)</label>
                <Input type="number" {...form.register("tableNumber")} placeholder="np. 1" />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Strona (opcja)</label>
                <Select
                  {...form.register("side")}
                  options={[
                    { label: "-", value: "" },
                    { label: "NS", value: "NS" },
                    { label: "EW", value: "EW" },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button type="button" variant="ghost" onClick={() => setIsAddPlayerOpen(false)}>Anuluj</Button>
            <Button type="submit" isLoading={addPlayerMutation.isPending} disabled={availablePlayers.length === 0}>Dodaj</Button>
          </div>
        </form>
      </Dialog>
    </MainLayout>
  );
}
