import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Lang = "pl" | "en";

type Dict = Record<string, string>;

const PL: Dict = {
  // ── Sidebar / nav
  "nav.menu": "Menu Główne",
  "nav.home": "Strona główna",
  "nav.tournaments": "Turnieje",
  "nav.players": "Baza graczy",
  "nav.table": "Widok stołu",
  "nav.logout": "Wyloguj się",
  "lang.label": "Język",

  // ── Tournaments page
  "t.list.title": "Moje turnieje",
  "t.list.subtitle": "Zarządzaj swoimi turniejami brydżowymi",
  "t.list.new": "Nowy turniej",
  "t.list.empty": "Brak turniejów",
  "t.list.empty.desc": "Nie masz jeszcze żadnych utworzonych turniejów.",
  "t.list.start": "Rozpocznij",
  "t.list.tabs.active": "Aktywne",
  "t.list.tabs.draft": "Szkice",
  "t.list.tabs.archive": "Archiwum",
  "t.list.tabs.all": "Wszystkie",
  "t.list.joinCode": "Kod dołączenia:",
  "t.status.draft": "Szkic",
  "t.status.active": "Aktywny",
  "t.status.finished": "Zakończony",
  "t.format.pairs": "Pary",
  "t.format.individual": "Indywidualny",
  "t.format.mixed": "Mieszany",
  "t.tables": "stołów",
  "t.rounds": "rund",

  // ── Tournament detail tabs
  "td.tab.tables": "Stoły",
  "td.tab.rounds": "Plan rund",
  "td.tab.results": "Wyniki",
  "td.tab.standings": "Ranking",
  "td.tab.stats": "Statystyki",
  "td.tab.ai": "AI",
  "td.tab.export": "Eksport",

  // ── Statistics
  "stats.title": "Statystyki rozszerzone",
  "stats.subtitle": "Pełna analityka turnieju, ulubione kontrakty, BA vs kolory, szlemy i ciekawe rankingi.",
  "stats.empty": "Brak wystarczających danych. Statystyki pojawią się po wpisaniu wyników.",
  "stats.totals.boards": "Rozdań",
  "stats.totals.pairs": "Aktywnych par",
  "stats.totals.avgImp": "Śr. IMP / rozdanie",
  "stats.dashboard.title": "Tablice par / graczy",
  "stats.col.entity": "Para / gracz",
  "stats.col.boards": "Rozd.",
  "stats.col.imps": "IMP",
  "stats.col.avg": "Śr.",
  "stats.col.declared": "Rozgr.",
  "stats.col.declaredMade": "Wyrob.",
  "stats.col.defended": "Obron.",
  "stats.col.defendedSet": "Wpadki opp.",
  "stats.col.nt": "BA",
  "stats.col.suits": "Kolor",
  "stats.col.slams": "Szlemy",
  "stats.col.x": "X / XX",
  "stats.col.bigSwings": "Duże swingi",
  "stats.col.fav": "Ulubiony",
  "stats.col.bestRound": "Najlep. runda",
  "stats.col.worstRound": "Najgor. runda",
  "stats.col.stdev": "Stabilność",

  "stats.rankings.title": "Ciekawe rankingi",
  "stats.rank.aggression": "Agresja",
  "stats.rank.aggression.desc": "Mieszanka szlemów, kontr i dużych swingów.",
  "stats.rank.stability": "Stabilność",
  "stats.rank.stability.desc": "Niższe odchylenie = równiejsza gra.",
  "stats.rank.defense": "Obrona",
  "stats.rank.defense.desc": "Wpadki przeciwników i kontry obronne.",
  "stats.rank.slams": "Szlemy",
  "stats.rank.slams.desc": "Najwięcej zalicytowanych szlemów (i wyrobionych).",
  "stats.rank.comeback": "Comeback",
  "stats.rank.comeback.desc": "Ostatnia 1/3 turnieju vs pierwsza 1/3.",

  // ── AI
  "ai.title": "AI — analiza i podpowiedzi",
  "ai.subtitle": "Modele językowe pomogą podsumować turniej, znajdą podejrzane wpisy i podpowiedzą, nad czym pracować.",
  "ai.summary.title": "Podsumowanie turnieju",
  "ai.summary.btn": "Wygeneruj podsumowanie",
  "ai.suspicious.title": "Podejrzane wpisy",
  "ai.suspicious.btn": "Skanuj wpisy",
  "ai.suspicious.empty": "Brak podejrzanych wpisów wykrytych heurystykami.",
  "ai.coaching.title": "Nad czym pracować",
  "ai.coaching.btn": "Wygeneruj wskazówki",
  "ai.coaching.pick": "Wybierz parę / gracza",
  "ai.loading": "Generuję…",
  "ai.error": "Nie udało się pobrać odpowiedzi AI.",

  // ── Export
  "export.title": "Eksport i archiwum",
  "export.subtitle": "Pobierz pełne dane turnieju do dalszej analizy lub udostępnienia.",
  "export.csv": "Pobierz CSV",
  "export.json": "Pobierz JSON",
  "export.share": "Skopiuj link do udostępnienia",
  "export.share.copied": "Link skopiowany!",

  "common.copy": "Kopiuj",
  "common.close": "Zamknij",
  "common.cancel": "Anuluj",
  "common.loading": "Ładowanie…",
};

const EN: Dict = {
  "nav.menu": "Main Menu",
  "nav.home": "Home",
  "nav.tournaments": "Tournaments",
  "nav.players": "Players",
  "nav.table": "Table view",
  "nav.logout": "Log out",
  "lang.label": "Language",

  "t.list.title": "My tournaments",
  "t.list.subtitle": "Manage your bridge tournaments",
  "t.list.new": "New tournament",
  "t.list.empty": "No tournaments",
  "t.list.empty.desc": "You haven't created any tournaments yet.",
  "t.list.start": "Get started",
  "t.list.tabs.active": "Active",
  "t.list.tabs.draft": "Drafts",
  "t.list.tabs.archive": "Archive",
  "t.list.tabs.all": "All",
  "t.list.joinCode": "Join code:",
  "t.status.draft": "Draft",
  "t.status.active": "Active",
  "t.status.finished": "Finished",
  "t.format.pairs": "Pairs",
  "t.format.individual": "Individual",
  "t.format.mixed": "Mixed",
  "t.tables": "tables",
  "t.rounds": "rounds",

  "td.tab.tables": "Tables",
  "td.tab.rounds": "Round plan",
  "td.tab.results": "Results",
  "td.tab.standings": "Standings",
  "td.tab.stats": "Statistics",
  "td.tab.ai": "AI",
  "td.tab.export": "Export",

  "stats.title": "Advanced statistics",
  "stats.subtitle": "Full tournament analytics — favourite contracts, NT vs suits, slams and fancy rankings.",
  "stats.empty": "Not enough data yet. Statistics will appear once results are entered.",
  "stats.totals.boards": "Boards",
  "stats.totals.pairs": "Active pairs",
  "stats.totals.avgImp": "Avg IMP / board",
  "stats.dashboard.title": "Pair / player dashboard",
  "stats.col.entity": "Pair / player",
  "stats.col.boards": "Bds",
  "stats.col.imps": "IMP",
  "stats.col.avg": "Avg",
  "stats.col.declared": "Decl.",
  "stats.col.declaredMade": "Made",
  "stats.col.defended": "Def.",
  "stats.col.defendedSet": "Sets vs opp",
  "stats.col.nt": "NT",
  "stats.col.suits": "Suits",
  "stats.col.slams": "Slams",
  "stats.col.x": "X / XX",
  "stats.col.bigSwings": "Big swings",
  "stats.col.fav": "Favourite",
  "stats.col.bestRound": "Best round",
  "stats.col.worstRound": "Worst round",
  "stats.col.stdev": "Stability",

  "stats.rankings.title": "Fancy rankings",
  "stats.rank.aggression": "Aggression",
  "stats.rank.aggression.desc": "Mix of slams, doubles and big swings.",
  "stats.rank.stability": "Stability",
  "stats.rank.stability.desc": "Lower stdev = steadier play.",
  "stats.rank.defense": "Defense",
  "stats.rank.defense.desc": "Opponent sets and defensive doubles.",
  "stats.rank.slams": "Slams",
  "stats.rank.slams.desc": "Most slams bid (and made).",
  "stats.rank.comeback": "Comeback",
  "stats.rank.comeback.desc": "Last 1/3 of the tournament vs the first 1/3.",

  "ai.title": "AI — insights & coaching",
  "ai.subtitle": "Language models help summarise the event, flag suspicious entries and suggest what to work on.",
  "ai.summary.title": "Tournament summary",
  "ai.summary.btn": "Generate summary",
  "ai.suspicious.title": "Suspicious entries",
  "ai.suspicious.btn": "Scan entries",
  "ai.suspicious.empty": "No suspicious entries detected by heuristics.",
  "ai.coaching.title": "What to work on",
  "ai.coaching.btn": "Generate tips",
  "ai.coaching.pick": "Pick pair / player",
  "ai.loading": "Generating…",
  "ai.error": "Could not fetch AI response.",

  "export.title": "Export & archive",
  "export.subtitle": "Download the full tournament data for further analysis or sharing.",
  "export.csv": "Download CSV",
  "export.json": "Download JSON",
  "export.share": "Copy share link",
  "export.share.copied": "Link copied!",

  "common.copy": "Copy",
  "common.close": "Close",
  "common.cancel": "Cancel",
  "common.loading": "Loading…",
};

const DICTS: Record<Lang, Dict> = { pl: PL, en: EN };

interface I18nContextType {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextType>({
  lang: "pl",
  setLang: () => {},
  t: (k, fb) => fb ?? k,
});

const STORAGE_KEY = "bridge.lang";

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window === "undefined") return "pl";
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "en" || stored === "pl" ? (stored as Lang) : "pl";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, lang);
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);

  const t = useCallback(
    (key: string, fallback?: string) => {
      return DICTS[lang][key] ?? fallback ?? DICTS.pl[key] ?? key;
    },
    [lang],
  );

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
