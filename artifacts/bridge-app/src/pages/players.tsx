import { useState } from "react";
import { useGetPlayers, useCreatePlayer, useUpdatePlayer, useDeletePlayer, getGetPlayersQueryKey, Player } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Pencil, Trash2, Users } from "lucide-react";

import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const playerSchema = z.object({
  fullName: z.string().min(2, "Imię i nazwisko jest wymagane"),
  nickname: z.string().optional(),
  email: z.string().email("Nieprawidłowy email").or(z.literal("")).optional(),
  phone: z.string().optional(),
});

type PlayerForm = z.infer<typeof playerSchema>;

export default function Players() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: players, isLoading } = useGetPlayers();
  
  const createMutation = useCreatePlayer();
  const updateMutation = useUpdatePlayer();
  const deleteMutation = useDeletePlayer();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);

  const form = useForm<PlayerForm>({
    resolver: zodResolver(playerSchema),
    defaultValues: {
      fullName: "", nickname: "", email: "", phone: ""
    }
  });

  const openCreate = () => {
    setEditingPlayer(null);
    form.reset({ fullName: "", nickname: "", email: "", phone: "" });
    setIsModalOpen(true);
  };

  const openEdit = (player: Player) => {
    setEditingPlayer(player);
    form.reset({
      fullName: player.fullName,
      nickname: player.nickname || "",
      email: player.email || "",
      phone: player.phone || "",
    });
    setIsModalOpen(true);
  };

  const onSubmit = (data: PlayerForm) => {
    if (editingPlayer) {
      updateMutation.mutate(
        { id: editingPlayer.id, data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetPlayersQueryKey() });
            setIsModalOpen(false);
            toast({ title: "Zaktualizowano gracza" });
          }
        }
      );
    } else {
      createMutation.mutate(
        { data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetPlayersQueryKey() });
            setIsModalOpen(false);
            toast({ title: "Dodano nowego gracza" });
          }
        }
      );
    }
  };

  const handleDelete = (id: string) => {
    if (confirm("Czy na pewno usunąć tego gracza z bazy?")) {
      deleteMutation.mutate({ id }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetPlayersQueryKey() });
          toast({ title: "Usunięto gracza" });
        }
      });
    }
  };

  return (
    <MainLayout>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-10 gap-4">
        <div>
          <h1 className="text-4xl font-display font-bold text-foreground">Baza graczy</h1>
          <p className="text-muted-foreground mt-2">Zarządzaj zawodnikami w swoim klubie</p>
        </div>
        <Button onClick={openCreate} className="shrink-0">
          <Plus className="mr-2 h-5 w-5" />
          Nowy gracz
        </Button>
      </div>

      {isLoading ? (
        <div className="animate-pulse space-y-4">
          {[1,2,3].map(i => <div key={i} className="h-16 bg-secondary/30 rounded-xl" />)}
        </div>
      ) : players?.length === 0 ? (
        <div className="glass-panel rounded-3xl p-12 text-center flex flex-col items-center">
          <div className="h-20 w-20 rounded-full bg-secondary/50 flex items-center justify-center mb-6">
            <Users className="h-10 w-10 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-bold mb-2">Pusta baza graczy</h3>
          <p className="text-muted-foreground mb-6 max-w-md">
            Dodaj graczy, aby móc przypisywać ich do turniejów i stołów.
          </p>
          <Button onClick={openCreate}>Dodaj pierwszego gracza</Button>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-secondary/50 text-muted-foreground">
                <tr>
                  <th className="px-6 py-4 font-medium border-b border-white/5">Imię i nazwisko</th>
                  <th className="px-6 py-4 font-medium border-b border-white/5">Pseudonim</th>
                  <th className="px-6 py-4 font-medium border-b border-white/5">Kontakt</th>
                  <th className="px-6 py-4 font-medium border-b border-white/5 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {players?.map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-6 py-4 font-medium text-foreground">{p.fullName}</td>
                    <td className="px-6 py-4 text-muted-foreground">{p.nickname || "-"}</td>
                    <td className="px-6 py-4 text-muted-foreground">
                      <div className="flex flex-col gap-1">
                        {p.email && <span>{p.email}</span>}
                        {p.phone && <span className="text-xs">{p.phone}</span>}
                        {!p.email && !p.phone && "-"}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleDelete(p.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingPlayer ? "Edytuj gracza" : "Nowy gracz"}
      >
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 mt-6">
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Imię i nazwisko *</label>
              <Input {...form.register("fullName")} error={form.formState.errors.fullName?.message} />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Pseudonim (opcjonalnie)</label>
              <Input {...form.register("nickname")} error={form.formState.errors.nickname?.message} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Email</label>
                <Input type="email" {...form.register("email")} error={form.formState.errors.email?.message} />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Telefon</label>
                <Input {...form.register("phone")} error={form.formState.errors.phone?.message} />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>Anuluj</Button>
            <Button type="submit" isLoading={createMutation.isPending || updateMutation.isPending}>
              Zapisz
            </Button>
          </div>
        </form>
      </Dialog>
    </MainLayout>
  );
}
