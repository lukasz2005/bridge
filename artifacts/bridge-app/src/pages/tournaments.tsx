import { useState } from "react";
import { Link } from "wouter";
import { useGetTournaments, useCreateTournament, getGetTournamentsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { Plus, Trophy, Calendar, Users, Hash } from "lucide-react";

import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

const createTournamentSchema = z.object({
  name: z.string().min(2, "Podaj nazwę turnieju"),
  format: z.enum(["pairs", "individual", "mixed"]),
  tableCount: z.coerce.number().int().min(1).max(20),
  roundCount: z.coerce.number().int().min(1).max(30),
  dealsPerRound: z.coerce.number().int().min(1).max(16),
  scoringMode: z.enum(["imp_table", "matchpoints"]),
  vulnerabilityMode: z.enum(["standard", "all_none"]),
});

type CreateTournamentForm = z.infer<typeof createTournamentSchema>;

export default function Tournaments() {
  const queryClient = useQueryClient();
  const { data: tournaments, isLoading } = useGetTournaments();
  const createMutation = useCreateTournament();
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const form = useForm<CreateTournamentForm>({
    resolver: zodResolver(createTournamentSchema),
    defaultValues: {
      format: "pairs",
      tableCount: 2,
      roundCount: 4,
      dealsPerRound: 4,
      scoringMode: "imp_table",
      vulnerabilityMode: "standard",
    }
  });

  const onSubmit = (data: CreateTournamentForm) => {
    createMutation.mutate(
      { data },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTournamentsQueryKey() });
          setIsCreateOpen(false);
          form.reset();
        }
      }
    );
  };

  const getFormatLabel = (format: string) => {
    switch(format) {
      case "pairs": return "Pary";
      case "individual": return "Indywidualny";
      case "mixed": return "Mieszany";
      default: return format;
    }
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      case "draft": return <Badge variant="secondary">Szkic</Badge>;
      case "active": return <Badge variant="success">Aktywny</Badge>;
      case "finished": return <Badge variant="outline">Zakończony</Badge>;
      default: return <Badge>{status}</Badge>;
    }
  };

  return (
    <MainLayout>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-10 gap-4">
        <div>
          <h1 className="text-4xl font-display font-bold text-foreground">Moje turnieje</h1>
          <p className="text-muted-foreground mt-2">Zarządzaj swoimi turniejami brydżowymi</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="shrink-0">
          <Plus className="mr-2 h-5 w-5" />
          Nowy turniej
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-48 rounded-2xl bg-secondary/20 animate-pulse border border-white/5" />
          ))}
        </div>
      ) : tournaments?.length === 0 ? (
        <div className="glass-panel rounded-3xl p-12 text-center flex flex-col items-center">
          <div className="h-20 w-20 rounded-full bg-secondary/50 flex items-center justify-center mb-6">
            <Trophy className="h-10 w-10 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-bold mb-2">Brak turniejów</h3>
          <p className="text-muted-foreground mb-6 max-w-md">
            Nie masz jeszcze żadnych utworzonych turniejów. Kliknij przycisk powyżej, aby stworzyć swój pierwszy turniej.
          </p>
          <Button onClick={() => setIsCreateOpen(true)}>Rozpocznij</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {tournaments?.map((t) => (
            <Link key={t.id} href={`/tournaments/${t.id}`} className="block group">
              <div className="glass-panel h-full rounded-2xl p-6 transition-all duration-300 hover:scale-[1.02] hover:border-primary/30 hover:shadow-primary/10">
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-xl font-bold line-clamp-2 text-foreground group-hover:text-primary transition-colors">
                    {t.name}
                  </h3>
                  {getStatusBadge(t.status)}
                </div>
                
                <div className="space-y-3 mb-6">
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Calendar className="mr-2 h-4 w-4" />
                    {format(new Date(t.createdAt), "d MMMM yyyy", { locale: pl })}
                  </div>
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Users className="mr-2 h-4 w-4" />
                    {getFormatLabel(t.format)}
                  </div>
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Hash className="mr-2 h-4 w-4" />
                    {t.tableCount} stołów • {t.roundCount} rund
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Kod dołączenia:</span>
                  <span className="font-mono text-sm font-bold bg-secondary/80 px-2 py-1 rounded text-primary">{t.joinCode}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Dialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Nowy turniej"
        description="Skonfiguruj parametry nowego turnieju."
      >
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 mt-6">
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Nazwa turnieju</label>
              <Input
                {...form.register("name")}
                error={form.formState.errors.name?.message}
                placeholder="np. Wiosenny Turniej Par"
              />
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Format</label>
                <Select
                  {...form.register("format")}
                  options={[
                    { label: "Pary", value: "pairs" },
                    { label: "Indywidualny", value: "individual" },
                    { label: "Mieszany", value: "mixed" },
                  ]}
                  error={form.formState.errors.format?.message}
                />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">System punktacji</label>
                <Select
                  {...form.register("scoringMode")}
                  options={[
                    { label: "IMP stołowe", value: "imp_table" },
                    { label: "Maxy (Matchpoints)", value: "matchpoints" },
                  ]}
                  error={form.formState.errors.scoringMode?.message}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Stoły</label>
                <Input type="number" {...form.register("tableCount")} error={form.formState.errors.tableCount?.message} />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Rundy</label>
                <Input type="number" {...form.register("roundCount")} error={form.formState.errors.roundCount?.message} />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Rozdania</label>
                <Input type="number" {...form.register("dealsPerRound")} error={form.formState.errors.dealsPerRound?.message} />
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Podatność na zaliczkę</label>
              <Select
                {...form.register("vulnerabilityMode")}
                options={[
                  { label: "Standardowy cykl (wg BBO/WBF)", value: "standard" },
                  { label: "Wszystkie rozdania bez podatności", value: "all_none" },
                ]}
                error={form.formState.errors.vulnerabilityMode?.message}
              />
            </div>
          </div>

          <div className="flex gap-3 justify-end pt-4">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Anuluj
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Utwórz turniej
            </Button>
          </div>
        </form>
      </Dialog>
    </MainLayout>
  );
}
