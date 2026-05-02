import { useState } from "react";
import { Download, FileJson, FileSpreadsheet, Link2, Check } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

export function TournamentExportTab({ tournamentId, joinCode }: { tournamentId: string; joinCode: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const download = (fmt: "csv" | "json") => {
    const url = `/api/tournaments/${tournamentId}/export?format=${fmt}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const shareLink = `${window.location.origin}${import.meta.env.BASE_URL}stol/${joinCode}`;

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold">{t("export.title")}</h2>
        <p className="text-muted-foreground text-sm mt-1">{t("export.subtitle")}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => download("csv")}
          className="glass-panel rounded-2xl border border-white/10 p-6 text-left hover:border-primary/30 transition-all group"
        >
          <FileSpreadsheet className="h-7 w-7 text-emerald-400 mb-3" />
          <p className="font-bold text-foreground">{t("export.csv")}</p>
          <p className="text-xs text-muted-foreground mt-1">CSV — Excel / Google Sheets</p>
        </button>

        <button
          type="button"
          onClick={() => download("json")}
          className="glass-panel rounded-2xl border border-white/10 p-6 text-left hover:border-primary/30 transition-all group"
        >
          <FileJson className="h-7 w-7 text-amber-400 mb-3" />
          <p className="font-bold text-foreground">{t("export.json")}</p>
          <p className="text-xs text-muted-foreground mt-1">JSON — pełny snapshot + analityka</p>
        </button>

        <button
          type="button"
          onClick={copyShare}
          className="glass-panel rounded-2xl border border-white/10 p-6 text-left hover:border-primary/30 transition-all group"
        >
          {copied ? (
            <Check className="h-7 w-7 text-green-400 mb-3" />
          ) : (
            <Link2 className="h-7 w-7 text-cyan-400 mb-3" />
          )}
          <p className="font-bold text-foreground">{copied ? t("export.share.copied") : t("export.share")}</p>
          <p className="text-xs text-muted-foreground mt-1 break-all">{shareLink}</p>
        </button>
      </div>

      <div className="glass-panel rounded-2xl border border-white/10 p-5 flex items-start gap-3">
        <Download className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
        <p className="text-xs text-muted-foreground leading-relaxed">
          CSV: round, table, board, contract, declarer, result, NS score, table IMPs.
          JSON: pełny snapshot turnieju + agregaty (per gracz / para).
        </p>
      </div>
    </div>
  );
}
