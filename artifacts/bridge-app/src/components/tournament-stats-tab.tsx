import { useQuery } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import { customFetch } from "@workspace/api-client-react";
import { BarChart3, Flame, Activity, Shield, Crown, TrendingUp } from "lucide-react";

export interface AnalyticsResponse {
  tournamentId: string;
  format: string;
  status: string;
  scoringMode: string;
  totals: { boards: number; pairs: number; avgImpsPerBoard: number };
  entities: Array<{
    pairId: string;
    side: string;
    homeTable?: number;
    label: string;
    boardsPlayed: number;
    totalImps: number;
    avgImpsPerBoard: number;
    declared: number;
    declaredMade: number;
    declaredSetRate: number;
    defended: number;
    defendedSet: number;
    defendedSetRate: number;
    ntCount: number;
    ntImps: number;
    suitsCount: number;
    suitsImps: number;
    slamsBid: number;
    slamsMade: number;
    doubledFor: number;
    doubledAgainst: number;
    redoubledCount: number;
    bigSwings: number;
    zeroBoards: number;
    favoriteContract?: string;
    bestRoundDelta: number;
    worstRoundDelta: number;
    stabilityStdev: number;
    aggressionScore: number;
    defenseScore: number;
    comebackScore: number;
  }>;
  rankings: {
    aggression: Array<{ pairId: string; label: string; value: number }>;
    stability: Array<{ pairId: string; label: string; value: number }>;
    defense: Array<{ pairId: string; label: string; value: number }>;
    slams: Array<{ pairId: string; label: string; value: number }>;
    comeback: Array<{ pairId: string; label: string; value: number }>;
  };
}

export function useAnalytics(tournamentId: string, enabled = true) {
  return useQuery<AnalyticsResponse>({
    queryKey: [`/api/tournaments/${tournamentId}/analytics`],
    queryFn: () => customFetch<AnalyticsResponse>(`/api/tournaments/${tournamentId}/analytics`, { method: "GET" }),
    enabled: enabled && !!tournamentId,
    refetchInterval: 30000,
  });
}

function impClass(v: number) {
  if (v > 0) return "text-green-400";
  if (v < 0) return "text-red-400";
  return "text-muted-foreground";
}

function RankingCard({
  title,
  desc,
  icon: Icon,
  rows,
  formatValue,
}: {
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  rows: Array<{ pairId: string; label: string; value: number }>;
  formatValue: (v: number) => string;
}) {
  return (
    <div className="glass-panel rounded-2xl border border-white/10 p-5">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="font-bold text-foreground">{title}</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-4">{desc}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground italic">—</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((r, idx) => (
            <li key={r.pairId} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 truncate">
                <span className={`text-xs font-mono w-5 ${idx === 0 ? "text-amber-400" : "text-muted-foreground"}`}>{idx + 1}.</span>
                <span className="truncate text-foreground">{r.label}</span>
              </span>
              <span className="font-mono text-xs font-bold text-primary shrink-0 ml-2">{formatValue(r.value)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function TournamentStatsTab({ tournamentId }: { tournamentId: string }) {
  const { t } = useI18n();
  const { data, isLoading, isError } = useAnalytics(tournamentId);

  if (isLoading) {
    return <div className="glass-panel rounded-2xl p-12 text-center text-muted-foreground border border-white/10">{t("common.loading")}</div>;
  }
  if (isError || !data || data.totals.boards === 0) {
    return (
      <div className="glass-panel rounded-2xl p-12 text-center border border-white/10">
        <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-40" />
        <h3 className="text-lg font-bold text-foreground mb-2">{t("stats.title")}</h3>
        <p className="text-muted-foreground text-sm">{t("stats.empty")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold">{t("stats.title")}</h2>
        <p className="text-muted-foreground text-sm mt-1">{t("stats.subtitle")}</p>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { k: "stats.totals.boards", v: data.totals.boards },
          { k: "stats.totals.pairs", v: data.totals.pairs },
          { k: "stats.totals.avgImp", v: data.totals.avgImpsPerBoard },
        ].map((c) => (
          <div key={c.k} className="glass-panel rounded-2xl border border-white/10 p-5">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{t(c.k)}</p>
            <p className="text-3xl font-display font-bold text-foreground mt-1">{c.v}</p>
          </div>
        ))}
      </div>

      {/* Fancy rankings */}
      <div>
        <h3 className="text-lg font-display font-bold mb-3">{t("stats.rankings.title")}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <RankingCard title={t("stats.rank.aggression")} desc={t("stats.rank.aggression.desc")} icon={Flame} rows={data.rankings.aggression} formatValue={(v) => v.toFixed(1)} />
          <RankingCard title={t("stats.rank.stability")} desc={t("stats.rank.stability.desc")} icon={Activity} rows={data.rankings.stability} formatValue={(v) => `σ ${v.toFixed(2)}`} />
          <RankingCard title={t("stats.rank.defense")} desc={t("stats.rank.defense.desc")} icon={Shield} rows={data.rankings.defense} formatValue={(v) => v.toFixed(1)} />
          <RankingCard title={t("stats.rank.slams")} desc={t("stats.rank.slams.desc")} icon={Crown} rows={data.rankings.slams} formatValue={(v) => `${v}`} />
          <RankingCard title={t("stats.rank.comeback")} desc={t("stats.rank.comeback.desc")} icon={TrendingUp} rows={data.rankings.comeback} formatValue={(v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1))} />
        </div>
      </div>

      {/* Pair / player dashboard */}
      <div>
        <h3 className="text-lg font-display font-bold mb-3">{t("stats.dashboard.title")}</h3>
        <div className="glass-panel rounded-2xl border border-white/10 overflow-x-auto">
          <table className="w-full text-sm min-w-[1000px]">
            <thead>
              <tr className="border-b border-white/10 bg-secondary/40 text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-left">{t("stats.col.entity")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.boards")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.imps")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.avg")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.declared")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.declaredMade")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.defended")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.defendedSet")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.nt")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.suits")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.slams")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.x")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.bigSwings")}</th>
                <th className="px-2 py-3 text-left">{t("stats.col.fav")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.bestRound")}</th>
                <th className="px-2 py-3 text-right">{t("stats.col.worstRound")}</th>
                <th className="px-2 py-3 text-right pr-4">{t("stats.col.stdev")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.entities.map((e) => (
                <tr key={e.pairId} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-2.5 text-foreground font-medium whitespace-nowrap">
                    {e.label}
                    {e.homeTable != null && <span className="text-muted-foreground text-xs ml-2 font-mono">[{e.side}/{e.homeTable}]</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">{e.boardsPlayed}</td>
                  <td className={`px-2 py-2.5 text-right font-mono font-bold ${impClass(e.totalImps)}`}>{e.totalImps > 0 ? `+${e.totalImps}` : e.totalImps}</td>
                  <td className={`px-2 py-2.5 text-right font-mono text-xs ${impClass(e.avgImpsPerBoard)}`}>{e.avgImpsPerBoard.toFixed(2)}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">{e.declared}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    {e.declared > 0 ? `${e.declaredMade}/${e.declared}` : "—"}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">{e.defended}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    {e.defended > 0 ? `${e.defendedSet} (${Math.round(e.defendedSetRate * 100)}%)` : "—"}
                  </td>
                  <td className={`px-2 py-2.5 text-right font-mono text-xs ${impClass(e.ntImps)}`}>{e.ntCount}<span className="text-muted-foreground"> ({e.ntImps >= 0 ? "+" : ""}{e.ntImps})</span></td>
                  <td className={`px-2 py-2.5 text-right font-mono text-xs ${impClass(e.suitsImps)}`}>{e.suitsCount}<span className="text-muted-foreground"> ({e.suitsImps >= 0 ? "+" : ""}{e.suitsImps})</span></td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    {e.slamsBid > 0 ? `${e.slamsMade}/${e.slamsBid}` : "—"}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    {e.doubledFor + e.doubledAgainst + e.redoubledCount > 0
                      ? `${e.doubledFor}/${e.doubledAgainst}${e.redoubledCount ? ` · XX${e.redoubledCount}` : ""}`
                      : "—"}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">{e.bigSwings}</td>
                  <td className="px-2 py-2.5 text-left text-xs text-muted-foreground">{e.favoriteContract ?? "—"}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs text-green-400">{e.bestRoundDelta > 0 ? `+${e.bestRoundDelta}` : e.bestRoundDelta}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs text-red-400">{e.worstRoundDelta}</td>
                  <td className="px-2 py-2.5 text-right pr-4 font-mono text-xs text-muted-foreground">{e.stabilityStdev.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
