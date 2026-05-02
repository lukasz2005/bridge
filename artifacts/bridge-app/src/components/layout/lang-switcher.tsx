import { useI18n, type Lang } from "@/lib/i18n";
import { Globe } from "lucide-react";

export function LangSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const opts: Array<{ value: Lang; label: string }> = [
    { value: "pl", label: "PL" },
    { value: "en", label: "EN" },
  ];
  return (
    <div className={`flex items-center gap-2 ${compact ? "" : "rounded-xl bg-white/5 px-3 py-2"}`}>
      <Globe className="h-4 w-4 text-muted-foreground" aria-label={t("lang.label")} />
      <div className="flex rounded-lg overflow-hidden border border-white/10">
        {opts.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => setLang(o.value)}
            className={`text-xs font-bold px-2.5 py-1 transition-colors ${
              lang === o.value
                ? "bg-primary text-white"
                : "bg-transparent text-muted-foreground hover:bg-white/5"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
