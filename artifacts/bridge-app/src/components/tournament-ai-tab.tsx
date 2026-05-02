import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { Sparkles, AlertTriangle, GraduationCap, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useAnalytics } from "./tournament-stats-tab";

interface SummaryResponse { summary: string }
interface SuspiciousResponse {
  flagged: Array<{ resultId: string; round: number; table: number; board: number; reasons: string[] }>;
  summary: string;
}
interface CoachingResponse { pairId: string; label: string; tips: string }

export function TournamentAiTab({ tournamentId, isOrganizer }: { tournamentId: string; isOrganizer: boolean }) {
  const { t, lang } = useI18n();
  const { data: analytics } = useAnalytics(tournamentId);

  const [summary, setSummary] = useState<string>("");
  const [suspicious, setSuspicious] = useState<SuspiciousResponse | null>(null);
  const [coaching, setCoaching] = useState<CoachingResponse | null>(null);
  const [pickedPair, setPickedPair] = useState<string>("");

  const summaryMut = useMutation<SummaryResponse, Error, void>({
    mutationFn: () =>
      customFetch<SummaryResponse>(`/api/tournaments/${tournamentId}/ai/summary`, {
        method: "POST",
        body: JSON.stringify({ lang }),
      }),
    onSuccess: (d) => setSummary(d.summary),
  });

  const suspiciousMut = useMutation<SuspiciousResponse, Error, void>({
    mutationFn: () =>
      customFetch<SuspiciousResponse>(`/api/tournaments/${tournamentId}/ai/suspicious`, {
        method: "POST",
        body: JSON.stringify({ lang }),
      }),
    onSuccess: (d) => setSuspicious(d),
  });

  const coachingMut = useMutation<CoachingResponse, Error, string>({
    mutationFn: (pairId: string) =>
      customFetch<CoachingResponse>(`/api/tournaments/${tournamentId}/ai/coaching`, {
        method: "POST",
        body: JSON.stringify({ lang, pairId: pairId || undefined }),
      }),
    onSuccess: (d) => setCoaching(d),
  });

  const entityOptions = [
    { label: t("ai.coaching.pick"), value: "" },
    ...(analytics?.entities.filter((e) => e.boardsPlayed > 0).map((e) => ({ label: e.label, value: e.pairId })) ?? []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold">{t("ai.title")}</h2>
        <p className="text-muted-foreground text-sm mt-1">{t("ai.subtitle")}</p>
      </div>

      {/* Summary */}
      <div className="glass-panel rounded-2xl border border-white/10 p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <h3 className="font-bold text-foreground">{t("ai.summary.title")}</h3>
          </div>
          <Button size="sm" onClick={() => summaryMut.mutate()} disabled={summaryMut.isPending}>
            {summaryMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
            {summaryMut.isPending ? t("ai.loading") : t("ai.summary.btn")}
          </Button>
        </div>
        {summary && (
          <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-foreground/90 leading-relaxed">
            {summary}
          </div>
        )}
        {summaryMut.isError && <p className="text-sm text-destructive mt-2">{t("ai.error")}</p>}
      </div>

      {/* Suspicious — organizer only */}
      {isOrganizer && (
        <div className="glass-panel rounded-2xl border border-white/10 p-5">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-400" />
              <h3 className="font-bold text-foreground">{t("ai.suspicious.title")}</h3>
            </div>
            <Button size="sm" variant="outline" onClick={() => suspiciousMut.mutate()} disabled={suspiciousMut.isPending}>
              {suspiciousMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <AlertTriangle className="h-4 w-4 mr-2" />}
              {suspiciousMut.isPending ? t("ai.loading") : t("ai.suspicious.btn")}
            </Button>
          </div>
          {suspicious && (
            <div className="space-y-3">
              {suspicious.flagged.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">{t("ai.suspicious.empty")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {suspicious.flagged.map((f) => (
                    <li key={f.resultId} className="flex items-start gap-2 text-foreground/90">
                      <span className="font-mono text-xs text-amber-400 shrink-0 mt-0.5">
                        R{f.round}/T{f.table}/B{f.board}
                      </span>
                      <span className="text-xs">{f.reasons.join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="pt-3 border-t border-white/10 prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-foreground/90 leading-relaxed">
                {suspicious.summary}
              </div>
            </div>
          )}
          {suspiciousMut.isError && <p className="text-sm text-destructive mt-2">{t("ai.error")}</p>}
        </div>
      )}

      {/* Coaching */}
      <div className="glass-panel rounded-2xl border border-white/10 p-5">
        <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-cyan-400" />
            <h3 className="font-bold text-foreground">{t("ai.coaching.title")}</h3>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={pickedPair}
              onChange={(e) => setPickedPair(e.target.value)}
              options={entityOptions}
              className="min-w-[220px]"
            />
            <Button size="sm" variant="outline" onClick={() => coachingMut.mutate(pickedPair)} disabled={coachingMut.isPending}>
              {coachingMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <GraduationCap className="h-4 w-4 mr-2" />}
              {coachingMut.isPending ? t("ai.loading") : t("ai.coaching.btn")}
            </Button>
          </div>
        </div>
        {coaching && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-cyan-400">{coaching.label}</p>
            <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-foreground/90 leading-relaxed">
              {coaching.tips}
            </div>
          </div>
        )}
        {coachingMut.isError && <p className="text-sm text-destructive mt-2">{t("ai.error")}</p>}
      </div>
    </div>
  );
}
