import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useGetTournaments, useCreateTournament, getGetTournamentsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { pl, enUS } from "date-fns/locale";
import { Plus, Trophy, Calendar, Users, Hash } from "lucide-react";

import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";

const createTournamentSchema = z.object({
  name: z.string().min(2, "Podaj nazwę turnieju"),
  format: z.enum(["pairs", "individual", "mixed"]),
  movementType: z.enum(["mitchell", "howell"]),
  tableCount: z.coerce.number().int().min(1).max(20),
  roundCount: z.coerce.number().int().min(1).max(30),
  dealsPerRound: z.coerce.number().int().min(1).max(16),
  scoringMode: z.enum(["imp_table", "rubber"]),
  vulnerabilityMode: z.enum([
    "standard",
    "all_none",
    "ns_first",
    "ew_first",
    "both_first",
  ]),
});

type CreateTournamentForm = z.infer<typeof createTournamentSchema>;
type FilterTab = "active" | "draft" | "archive" | "all";

export default function Tournaments() {
  const queryClient = useQueryClient();
  const { data: tournaments, isLoading } = useGetTournaments();
  const createMutation = useCreateTournament();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [filter, setFilter] = useState<FilterTab>("active");
  const { t, lang } = useI18n();

  const form = useForm<CreateTournamentForm>({
    resolver: zodResolver(createTournamentSchema),
    defaultValues: {
      format: "pairs",
      movementType: "howell",
      tableCount: 2,
      roundCount: 4,
      dealsPerRound: 4,
      scoringMode: "imp_table",
      vulnerabilityMode: "standard",
    }
  });

  const watchedFormat = form.watch("format");
  const watchedScoring = form.watch("scoringMode");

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

  const getFormatLabel = (fmt: string) => {
    switch (fmt) {
      case "pairs": return t("t.format.pairs");
      case "individual": return t("t.format.individual");
      case "mixed": return t("t.format.mixed");
      default: return fmt;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "draft": return <Badge variant="secondary">{t("t.status.draft")}</Badge>;
      case "active": return <Badge variant="success">{t("t.status.active")}</Badge>;
      case "finished": return <Badge variant="outline">{t("t.status.finished")}</Badge>;
      default: return <Badge>{status}</Badge>;
    }
  };

  const counts = useMemo(() => {
    const all = tournaments ?? [];
    return {
      active: all.filter((t) => t.status === "active").length,
      draft: all.filter((t) => t.status === "draft").length,
      archive: all.filter((t) => t.status === "finished").length,
      all: all.length,
    };
  }, [tournaments]);

  const filtered = useMemo(() => {
    const all = tournaments ?? [];
    if (filter === "all") return all;
    if (filter === "archive") return all.filter((t) => t.status === "finished");
    return all.filter((t) => t.status === filter);
  }, [tournaments, filter]);

  const tabs: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: "active", label: t("t.list.tabs.active"), count: counts.active },
    { key: "draft", label: t("t.list.tabs.draft"), count: counts.draft },
    { key: "archive", label: t("t.list.tabs.archive"), count: counts.archive },
    { key: "all", label: t("t.list.tabs.all"), count: counts.all },
  ];

  return (
    <MainLayout>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-10 gap-4">
        <div>
          <h1 className="text-4xl font-display font-bold text-foreground">{t("t.list.title")}</h1>
          <p className="text-muted-foreground mt-2">{t("t.list.subtitle")}</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="shrink-0">
          <Plus className="mr-2 h-5 w-5" />
          {t("t.list.new")}
        </Button>
      </div>

      <div className="flex gap-1 mb-6 p-1 bg-secondary/30 rounded-xl border border-white/5 w-fit">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              filter === tab.key
                ? "bg-primary text-white shadow-lg shadow-primary/20"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${
              filter === tab.key ? "bg-white/20" : "bg-secondary/60 text-muted-foreground"
            }`}>{tab.count}</span>
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-48 rounded-2xl bg-secondary/20 animate-pulse border border-white/5" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel rounded-3xl p-12 text-center flex flex-col items-center">
          <div className="h-20 w-20 rounded-full bg-secondary/50 flex items-center justify-center mb-6">
            <Trophy className="h-10 w-10 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-bold mb-2">{t("t.list.empty")}</h3>
          <p className="text-muted-foreground mb-6 max-w-md">{t("t.list.empty.desc")}</p>
          <Button onClick={() => setIsCreateOpen(true)}>{t("t.list.start")}</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filtered.map((ti) => (
            <Link key={ti.id} href={`/tournaments/${ti.id}`} className="block group">
              <div className="glass-panel h-full rounded-2xl p-6 transition-all duration-300 hover:scale-[1.02] hover:border-primary/30 hover:shadow-primary/10">
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-xl font-bold line-clamp-2 text-foreground group-hover:text-primary transition-colors">
                    {ti.name}
                  </h3>
                  {getStatusBadge(ti.status)}
                </div>

                <div className="space-y-3 mb-6">
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Calendar className="mr-2 h-4 w-4" />
                    {format(new Date(ti.createdAt), "d MMMM yyyy", { locale: lang === "en" ? enUS : pl })}
                  </div>
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Users className="mr-2 h-4 w-4" />
                    {getFormatLabel(ti.format)}
                  </div>
                  <div className="flex items-center text-sm text-muted-foreground">
                    <Hash className="mr-2 h-4 w-4" />
                    {ti.tableCount} {t("t.tables")} • {ti.roundCount} {t("t.rounds")}
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{t("t.list.joinCode")}</span>
                  <span className="font-mono text-sm font-bold bg-secondary/80 px-2 py-1 rounded text-primary">{ti.joinCode}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Dialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title={t("t.list.new")}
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

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Format</label>
              <Select
                {...form.register("format")}
                options={[
                  { label: t("t.format.pairs"), value: "pairs" },
                  { label: t("t.format.individual"), value: "individual" },
                  { label: t("t.format.mixed"), value: "mixed" },
                ]}
                error={form.formState.errors.format?.message}
              />
            </div>

            {watchedFormat === "pairs" && (
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">System ruchu</label>
                <Select
                  {...form.register("movementType")}
                  options={[
                    { label: "Howella — wszyscy się ruszają, każda para gra z każdą", value: "howell" },
                    { label: "Mitchella — NS stałe, EW rotuje", value: "mitchell" },
                  ]}
                  error={form.formState.errors.movementType?.message}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  System Howella: dla N stołów potrzebujesz 2N–1 rund, aby każda para zmierzyła się z każdą inną.
                </p>
              </div>
            )}

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">{t("t.tables")}</label>
                <Input type="number" {...form.register("tableCount")} error={form.formState.errors.tableCount?.message} />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">{t("t.rounds")}</label>
                <Input type="number" {...form.register("roundCount")} error={form.formState.errors.roundCount?.message} />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Rozdania</label>
                <Input type="number" {...form.register("dealsPerRound")} error={form.formState.errors.dealsPerRound?.message} />
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Sposób liczenia punktów</label>
              <Select
                {...form.register("scoringMode")}
                options={[
                  { label: "IMP stołowy — NS kontra EW przy tym samym stole", value: "imp_table" },
                  { label: "Robrowy — klasyczne punkty, gramy robra", value: "rubber" },
                ]}
                error={form.formState.errors.scoringMode?.message}
              />
            </div>

            {watchedScoring !== "rubber" && (
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Schemat podatności</label>
                <Select
                  {...form.register("vulnerabilityMode")}
                  options={[
                    { label: "Standardowy cykl WBF (#1: obie po)", value: "standard" },
                    { label: "Bez podatności (wszystkie rozdania)", value: "all_none" },
                    { label: "NS przed od pierwszego rozdania", value: "ns_first" },
                    { label: "EW przed od pierwszego rozdania", value: "ew_first" },
                    { label: "Obie przed od pierwszego rozdania", value: "both_first" },
                  ]}
                  error={form.formState.errors.vulnerabilityMode?.message}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Cykl 16 rozdań WBF, przesunięty tak, aby pierwsze rozdanie miało wybraną podatność.
                </p>
              </div>
            )}

            {watchedScoring === "rubber" && (
              <p className="text-xs text-muted-foreground bg-secondary/40 rounded-lg px-3 py-2">
                W grze robrowej podatność zależy od aktualnego stanu robra (kto wygrał grę). Aplikacja oblicza ją automatycznie dla każdego rozdania.
              </p>
            )}
          </div>

          <div className="flex gap-3 justify-end pt-4">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>
              {t("common.cancel")}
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
