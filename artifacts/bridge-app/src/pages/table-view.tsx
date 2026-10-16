import { useEffect, useRef, useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import {
  useJoinTournament,
  useGetTournamentRounds,
  useLogout,
  useSelfJoinTournament,
  useGetTournamentResults,
  useGetTournamentStandings,
  useSubmitTournamentResult,
  useGetResultHistory,
  getJoinTournamentQueryKey,
  getGetDuplicateStateQueryKey,
  getGetTournamentQueryKey,
  getTournamentResultsQueryKey,
  getTournamentStandingsQueryKey,
  getResultHistoryQueryKey,
} from "@workspace/api-client-react";
import type {
  DealInfo,
  BoardResult,
  StandingEntry,
  BoardResultChange,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Users,
  Hash,
  RefreshCw,
  ArrowLeft,
  LogOut,
  CalendarDays,
  UserCheck,
  UserPlus,
  MapPin,
  CheckCircle2,
  Pencil,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Trophy,
  Medal,
  History,
  AlertCircle,
  ArrowDownToLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DuplicateTournamentPanel } from "@/components/duplicate/duplicate-tournament-panel";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import {
  calculateBridgeScore,
  contractLabel,
  nsScoreLabel,
  computeRubberGameState,
} from "@/utils/bridgeScoring";
import type { Suit, Doubled, Direction, Vulnerability } from "@/utils/bridgeScoring";

const SUIT_OPTIONS: { value: Suit; label: string; color: string }[] = [
  { value: "C", label: "♣", color: "text-green-400 border-green-500/40 bg-green-500/10 hover:bg-green-500/20" },
  { value: "D", label: "♦", color: "text-orange-400 border-orange-500/40 bg-orange-500/10 hover:bg-orange-500/20" },
  { value: "H", label: "♥", color: "text-red-400 border-red-500/40 bg-red-500/10 hover:bg-red-500/20" },
  { value: "S", label: "♠", color: "text-blue-400 border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20" },
  { value: "NT", label: "BA", color: "text-purple-400 border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20" },
];

function DealResultEntry({
  deal,
  tournamentId,
  roundNumber,
  tableNumber,
  existingResult,
  onSaved,
  scoringMode,
  registerRef,
}: {
  deal: DealInfo;
  tournamentId: string;
  roundNumber: number;
  tableNumber: number;
  existingResult?: BoardResult;
  onSaved: (savedBoard: number, savedResultId?: string) => void;
  scoringMode?: string;
  registerRef?: (boardNumber: number, el: HTMLDivElement | null) => void;
}) {
  const [editing, setEditing] = useState(!existingResult);
  const [level, setLevel] = useState<number | null>(existingResult?.level ?? null);
  const [suit, setSuit] = useState<Suit | null>((existingResult?.suit as Suit) ?? null);
  const [doubled, setDoubled] = useState<Doubled>((existingResult?.doubled as Doubled) ?? "none");
  const [declarer, setDeclarer] = useState<Direction | null>((existingResult?.declarer as Direction) ?? null);
  const [made, setMade] = useState<boolean>(existingResult ? existingResult.result >= 0 : true);
  const [trickCount, setTrickCount] = useState<number>(
    existingResult ? Math.abs(existingResult.result) : 0,
  );
  const [reason, setReason] = useState<string>("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const submitMutation = useSubmitTournamentResult();

  const isEditingExisting = !!existingResult && editing;

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    registerRef?.(deal.absoluteBoardNumber, wrapperRef.current);
    return () => registerRef?.(deal.absoluteBoardNumber, null);
  }, [registerRef, deal.absoluteBoardNumber]);

  // Reset transient state whenever existingResult identity changes (e.g. cancel edit, refetch).
  useEffect(() => {
    setReason("");
    setReasonError(null);
    setServerError(null);
  }, [existingResult?.id, editing]);

  const vulnerability = deal.vulnerability as Vulnerability;
  const result = made ? trickCount : -trickCount;
  const maxOvertricks = level ? 7 - level : 6;
  const maxUndertricks = level ? level + 6 : 13;

  const canPreview = level !== null && suit !== null && declarer !== null;
  const previewScore = canPreview
    ? calculateBridgeScore(level!, suit!, doubled, declarer!, result, vulnerability)
    : null;

  // Detect whether the form actually differs from the saved result (so we only require a reason on real changes).
  const formDiffersFromExisting =
    !!existingResult &&
    (existingResult.level !== level ||
      existingResult.suit !== suit ||
      existingResult.doubled !== doubled ||
      existingResult.declarer !== declarer ||
      existingResult.result !== result);

  const handleSubmit = () => {
    if (!level || !suit || !declarer) return;
    setServerError(null);
    setReasonError(null);
    if (isEditingExisting && formDiffersFromExisting && reason.trim().length < 3) {
      setReasonError("Podaj powód zmiany (min. 3 znaki).");
      return;
    }
    submitMutation.mutate(
      {
        id: tournamentId,
        data: {
          roundNumber,
          tableNumber,
          absoluteBoardNumber: deal.absoluteBoardNumber,
          level,
          suit,
          doubled,
          declarer,
          result,
          ...(isEditingExisting && formDiffersFromExisting ? { reason: reason.trim() } : {}),
        },
      },
      {
        onSuccess: (saved) => {
          setEditing(false);
          setReason("");
          // Pass back the result id so the parent can invalidate that result's audit-history query.
          const savedId = (saved as BoardResult | undefined)?.id ?? existingResult?.id;
          onSaved(deal.absoluteBoardNumber, savedId);
        },
        onError: (err: unknown) => {
          const apiErr = err as { error?: { error?: string; code?: string } } | undefined;
          const msg = apiErr?.error?.error ?? "Nie udało się zapisać. Spróbuj ponownie.";
          setServerError(msg);
        },
      },
    );
  };

  const handleCancelEdit = () => {
    setEditing(false);
    setReason("");
    setReasonError(null);
    setServerError(null);
    if (existingResult) {
      setLevel(existingResult.level);
      setSuit(existingResult.suit as Suit);
      setDoubled(existingResult.doubled as Doubled);
      setDeclarer(existingResult.declarer as Direction);
      setMade(existingResult.result >= 0);
      setTrickCount(Math.abs(existingResult.result));
    }
  };

  const vulColors: Record<string, string> = {
    none: "text-gray-400",
    ns: "text-red-400",
    ew: "text-red-400",
    both: "text-red-400",
  };

  if (!editing && existingResult) {
    const label = contractLabel(
      existingResult.level,
      existingResult.suit as Suit,
      existingResult.doubled as Doubled,
      existingResult.declarer as Direction,
    );
    const resultText = existingResult.result >= 0
      ? existingResult.result === 0 ? "dokładnie" : `+${existingResult.result} nad.`
      : `${existingResult.result} dół`;
    const scoreText = nsScoreLabel(existingResult.nsScore);

    return (
      <div ref={wrapperRef} className="bg-secondary/40 rounded-xl border border-white/10">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-green-400 shrink-0" />
              <span className="font-mono text-sm font-bold text-foreground">#{deal.absoluteBoardNumber}</span>
            </div>
            <span className="font-mono font-bold text-primary text-sm">{label}</span>
            <span className="text-xs text-muted-foreground">{resultText}</span>
            <span className={`text-xs font-bold ${existingResult.nsScore >= 0 ? "text-blue-400" : "text-orange-400"}`}>
              {scoreText}
            </span>
            <span className={`text-xs ${vulColors[deal.vulnerability] ?? "text-gray-400"}`}>
              {deal.vulnerabilityLabel}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setShowHistory((v) => !v)}
              className={`p-1 rounded transition-colors ${
                showHistory ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
              title="Historia zmian"
            >
              <History className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setEditing(true)}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded"
              title="Popraw wynik"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {showHistory && (
          <ResultHistoryPanel tournamentId={tournamentId} resultId={existingResult.id} />
        )}
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className="bg-secondary/30 rounded-xl border border-primary/20 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-primary text-sm">#{deal.absoluteBoardNumber}</span>
          <span className="text-xs text-muted-foreground">Rozdaje: <span className="font-bold text-foreground">{deal.dealer}</span></span>
          <span className={`text-xs ${vulColors[deal.vulnerability] ?? "text-gray-400"}`}>{deal.vulnerabilityLabel}</span>
          {isEditingExisting && (
            <span className="text-xs px-2 py-0.5 rounded bg-yellow-500/15 text-yellow-300 border border-yellow-500/30">
              Edycja
            </span>
          )}
        </div>
        {existingResult && (
          <button onClick={handleCancelEdit} className="text-muted-foreground hover:text-foreground p-1" title="Anuluj">
            <ChevronUp className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <div className="text-xs text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">Poziom</div>
          <div className="flex gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((l) => (
              <button
                key={l}
                onClick={() => {
                  setLevel(l);
                  if (made && trickCount > 7 - l) setTrickCount(7 - l);
                  if (!made && trickCount > l + 6) setTrickCount(l + 6);
                }}
                className={`h-9 w-9 rounded-lg text-sm font-bold border transition-all ${
                  level === l
                    ? "bg-primary text-white border-primary shadow-lg shadow-primary/20"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30 hover:text-foreground"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">Kolor</div>
          <div className="flex gap-1.5">
            {SUIT_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => setSuit(s.value)}
                className={`h-9 px-3 rounded-lg text-sm font-bold border transition-all ${
                  suit === s.value
                    ? s.color + " ring-1 ring-current shadow-md"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">Kontra</div>
          <div className="flex gap-1.5">
            {(["none", "doubled", "redoubled"] as Doubled[]).map((d) => (
              <button
                key={d}
                onClick={() => setDoubled(d)}
                className={`h-9 px-4 rounded-lg text-sm font-bold border transition-all ${
                  doubled === d
                    ? "bg-primary text-white border-primary"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30"
                }`}
              >
                {d === "none" ? "—" : d === "doubled" ? "X" : "XX"}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">Deklarant</div>
          <div className="flex gap-1.5">
            {(["N", "E", "S", "W"] as Direction[]).map((dir) => (
              <button
                key={dir}
                onClick={() => setDeclarer(dir)}
                className={`h-9 w-9 rounded-lg text-sm font-bold border transition-all ${
                  declarer === dir
                    ? "bg-primary text-white border-primary"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30"
                }`}
              >
                {dir}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">Wynik</div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex gap-1.5">
              <button
                onClick={() => { setMade(true); setTrickCount(0); }}
                className={`h-9 px-4 rounded-lg text-sm font-bold border transition-all ${
                  made
                    ? "bg-green-500/30 text-green-300 border-green-500/50"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30"
                }`}
              >
                Zaliczone ↑
              </button>
              <button
                onClick={() => { setMade(false); setTrickCount(1); }}
                className={`h-9 px-4 rounded-lg text-sm font-bold border transition-all ${
                  !made
                    ? "bg-red-500/30 text-red-300 border-red-500/50"
                    : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30"
                }`}
              >
                Padł ↓
              </button>
            </div>

            {made ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Nadróbki:</span>
                <button
                  onClick={() => setTrickCount(Math.max(0, trickCount - 1))}
                  className="h-7 w-7 rounded-lg bg-secondary/50 border border-white/10 text-foreground font-bold text-sm hover:bg-secondary transition-colors"
                  disabled={trickCount <= 0}
                >
                  −
                </button>
                <span className="w-5 text-center font-mono font-bold text-foreground">{trickCount}</span>
                <button
                  onClick={() => setTrickCount(Math.min(maxOvertricks, trickCount + 1))}
                  className="h-7 w-7 rounded-lg bg-secondary/50 border border-white/10 text-foreground font-bold text-sm hover:bg-secondary transition-colors"
                  disabled={level !== null && trickCount >= maxOvertricks}
                >
                  +
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Dołów:</span>
                <button
                  onClick={() => setTrickCount(Math.max(1, trickCount - 1))}
                  className="h-7 w-7 rounded-lg bg-secondary/50 border border-white/10 text-foreground font-bold text-sm hover:bg-secondary transition-colors"
                  disabled={trickCount <= 1}
                >
                  −
                </button>
                <span className="w-5 text-center font-mono font-bold text-foreground">{trickCount}</span>
                <button
                  onClick={() => setTrickCount(Math.min(maxUndertricks, trickCount + 1))}
                  className="h-7 w-7 rounded-lg bg-secondary/50 border border-white/10 text-foreground font-bold text-sm hover:bg-secondary transition-colors"
                  disabled={level !== null && trickCount >= maxUndertricks}
                >
                  +
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {isEditingExisting && formDiffersFromExisting && (
        <div className="pt-3 border-t border-white/10 space-y-1.5">
          <label className="text-xs font-medium uppercase tracking-wider text-yellow-300 flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5" />
            Powód zmiany (wymagany)
          </label>
          <Input
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError) setReasonError(null);
            }}
            placeholder="np. zła deklaracja, błąd przy wpisywaniu, korekta sędziowska"
            maxLength={280}
            error={reasonError ?? undefined}
          />
        </div>
      )}

      {canPreview && (
        <div className="flex items-center justify-between pt-2 border-t border-white/10 gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-mono text-primary font-bold text-sm">
              {contractLabel(level!, suit!, doubled, declarer!)}
            </span>
            <span className={`font-bold text-sm ${previewScore! >= 0 ? "text-blue-400" : "text-orange-400"}`}>
              {nsScoreLabel(previewScore!)}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {existingResult && (
              <Button size="sm" variant="ghost" onClick={handleCancelEdit} disabled={submitMutation.isPending}>
                Anuluj
              </Button>
            )}
            <Button
              size="sm"
              onClick={handleSubmit}
              isLoading={submitMutation.isPending}
              disabled={!canPreview || (isEditingExisting && !formDiffersFromExisting)}
            >
              Zapisz
            </Button>
          </div>
        </div>
      )}

      {serverError && (
        <p className="text-xs text-destructive flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {serverError}
        </p>
      )}
    </div>
  );
}

function ResultHistoryPanel({ tournamentId, resultId }: { tournamentId: string; resultId: string }) {
  const { data, isLoading, isError } = useGetResultHistory(tournamentId, resultId);

  if (isLoading) {
    return (
      <div className="border-t border-white/10 px-4 py-3 text-xs text-muted-foreground">
        Ładuję historię…
      </div>
    );
  }
  if (isError) {
    return (
      <div className="border-t border-white/10 px-4 py-3 text-xs text-destructive">
        Nie udało się pobrać historii.
      </div>
    );
  }
  const changes = data?.changes ?? [];
  if (changes.length === 0) {
    return (
      <div className="border-t border-white/10 px-4 py-3 text-xs text-muted-foreground italic">
        Brak zmian — wynik wpisany raz, bez korekt.
      </div>
    );
  }
  const fmt = (c: BoardResultChange["oldData"]) => {
    const trick = c.result >= 0
      ? c.result === 0 ? "dokł." : `+${c.result}`
      : `${c.result}`;
    const dbl = c.doubled === "doubled" ? "X" : c.doubled === "redoubled" ? "XX" : "";
    return `${c.level}${c.suit}${dbl} ${c.declarer} ${trick} (NS ${nsScoreLabel(c.nsScore)})`;
  };
  return (
    <div className="border-t border-white/10 px-4 py-3 space-y-2">
      <div className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
        Historia zmian ({changes.length})
      </div>
      <ul className="space-y-2">
        {changes.map((ch: BoardResultChange) => (
          <li key={ch.id} className="bg-secondary/40 rounded-lg p-2.5 border border-white/5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-medium text-foreground">{ch.changedByLabel ?? "Użytkownik"}</span>
              <span className="text-muted-foreground">
                {new Date(ch.createdAt).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })}
              </span>
            </div>
            <div className="text-muted-foreground italic">„{ch.reason}"</div>
            <div className="font-mono text-[11px]">
              <span className="text-orange-400 line-through opacity-80">{fmt(ch.oldData)}</span>
              <span className="text-muted-foreground mx-1.5">→</span>
              <span className="text-blue-400">{fmt(ch.newData)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TableCard({
  tableNumber,
  tableName,
  ns,
  ew,
  isHighlighted,
  myPlayerId,
}: {
  tableNumber: number;
  tableName?: string;
  ns: { fullName: string; nickname?: string | null; playerId?: string }[];
  ew: { fullName: string; nickname?: string | null; playerId?: string }[];
  isHighlighted?: boolean;
  myPlayerId?: string | null;
}) {
  const renderPlayer = (p: { fullName: string; nickname?: string | null; playerId?: string }, i: number) => {
    const isMe = !!myPlayerId && p.playerId === myPlayerId;
    return (
      <li key={i} className={`flex items-center gap-1.5 ${isMe ? "text-primary font-bold" : ""}`}>
        {isMe && <UserCheck className="h-3.5 w-3.5 shrink-0 text-primary" />}
        <span className={isMe ? "text-primary" : "font-medium text-foreground"}>{p.fullName}</span>
        {p.nickname && <span className="text-xs text-muted-foreground">({p.nickname})</span>}
        {isMe && <span className="text-xs text-primary/70 ml-0.5">– ty</span>}
      </li>
    );
  };

  return (
    <div className={`glass-panel rounded-2xl p-6 border ${isHighlighted ? "border-primary/50 ring-1 ring-primary/30" : "border-white/10"}`}>
      <div className="flex items-center gap-3 mb-5">
        <div className={`h-10 w-10 rounded-xl ${isHighlighted ? "bg-primary/30 border-primary/50" : "bg-primary/20 border-primary/30"} flex items-center justify-center border`}>
          <span className="font-mono font-bold text-primary text-lg">{tableNumber}</span>
        </div>
        <div>
          <h3 className="text-lg font-bold text-foreground">{tableName || `Stół ${tableNumber}`}</h3>
          {isHighlighted && (
            <div className="flex items-center gap-1 text-xs text-primary/80 mt-0.5">
              <MapPin className="h-3 w-3" />
              Twój stół
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-blue-400 mb-3">NS (Północ–Południe)</div>
          {ns.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">Brak graczy</p>
          ) : (
            <ul className="space-y-2">{ns.map(renderPlayer)}</ul>
          )}
        </div>

        <div className="bg-orange-500/10 border border-orange-500/20 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-orange-400 mb-3">EW (Wschód–Zachód)</div>
          {ew.length === 0 ? (
            <p className="text-muted-foreground text-sm italic">Brak graczy</p>
          ) : (
            <ul className="space-y-2">{ew.map(renderPlayer)}</ul>
          )}
        </div>
      </div>
    </div>
  );
}

function RoundInfoPanel({
  tournamentId,
  currentRound,
  tableNames,
  myTableNumber,
  results,
  onResultSaved,
  scoringMode,
}: {
  tournamentId: string;
  currentRound: number;
  tableNames: Record<string, string>;
  myTableNumber?: number | null;
  results: BoardResult[];
  onResultSaved: () => void;
  scoringMode?: string;
}) {
  const queryClient = useQueryClient();
  const { data: roundsData } = useGetTournamentRounds(tournamentId);
  const round = roundsData?.rounds.find((r) => r.roundNumber === currentRound);
  const isIndividual = roundsData?.format === "individual";

  const [expandedScoring, setExpandedScoring] = useState<Set<number>>(new Set());
  const [tapeNotice, setTapeNotice] = useState<{ table: number; nextBoard: number } | null>(null);
  // Refs map: tableNumber -> boardNumber -> element. Used for tryb taśmowy auto-scroll.
  const dealRefs = useRef<Map<number, Map<number, HTMLDivElement | null>>>(new Map());

  const registerDealRef = (tableNumber: number) => (boardNumber: number, el: HTMLDivElement | null) => {
    let inner = dealRefs.current.get(tableNumber);
    if (!inner) {
      inner = new Map();
      dealRefs.current.set(tableNumber, inner);
    }
    if (el === null) inner.delete(boardNumber);
    else inner.set(boardNumber, el);
  };

  const handleSavedAdvance = (tableNumber: number) => async (savedBoard: number, savedResultId?: string) => {
    onResultSaved();
    // Also invalidate this result's audit history so the panel reflects the just-written change.
    if (savedResultId) {
      await queryClient.invalidateQueries({
        queryKey: getResultHistoryQueryKey(tournamentId, savedResultId),
      });
    }
    if (!round) return;
    const tableData = round.tables.find((tt) => tt.tableNumber === tableNumber);
    if (!tableData) return;
    // Refetch the latest results so we don't rely on the stale `results` prop captured in this closure
    // (other devices may have entered scores in the meantime).
    let freshResults: BoardResult[] = results;
    try {
      const fresh = await queryClient.fetchQuery<{ results: BoardResult[] }>({
        queryKey: getTournamentResultsQueryKey(tournamentId),
      });
      if (fresh?.results) freshResults = fresh.results;
    } catch {
      // Fall back to stale results if refetch fails — better to scroll than to do nothing.
    }
    const filledSet = new Set<number>(
      freshResults
        .filter((r) => r.roundNumber === currentRound && r.tableNumber === tableNumber)
        .map((r) => r.absoluteBoardNumber),
    );
    filledSet.add(savedBoard);
    // Search forward first; if nothing remains forward, wrap to the start.
    const ordered = [...tableData.deals].sort((a, b) => a.absoluteBoardNumber - b.absoluteBoardNumber);
    const forward = ordered.find((d) => d.absoluteBoardNumber > savedBoard && !filledSet.has(d.absoluteBoardNumber));
    const wrap = forward ?? ordered.find((d) => !filledSet.has(d.absoluteBoardNumber));
    if (!wrap) {
      setTapeNotice(null);
      return;
    }
    setTapeNotice({ table: tableNumber, nextBoard: wrap.absoluteBoardNumber });
    // Wait two frames so the freshly-saved deal collapses and the next form mounts before we scroll.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = dealRefs.current.get(tableNumber)?.get(wrap.absoluteBoardNumber);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    });
  };

  // Clear the tape notice after a few seconds so it doesn't linger.
  useEffect(() => {
    if (!tapeNotice) return;
    const t = window.setTimeout(() => setTapeNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [tapeNotice]);

  if (!roundsData || !round) return null;

  const toggleScoring = (tableNumber: number) => {
    setExpandedScoring((prev) => {
      const next = new Set(prev);
      if (next.has(tableNumber)) next.delete(tableNumber);
      else next.add(tableNumber);
      return next;
    });
  };

  return (
    <div className="mb-8">
      <div className="flex items-center gap-3 mb-4">
        <CalendarDays className="h-5 w-5 text-primary" />
        <h2 className="text-xl font-bold text-foreground">
          Runda {currentRound} z {roundsData.rounds.length}
        </h2>
        <span className="bg-green-500/20 text-green-400 text-xs font-medium px-2 py-0.5 rounded border border-green-500/20">● Trwa teraz</span>
      </div>

      <div className="space-y-4">
        {round.tables.map((t) => {
          const isMyTable = myTableNumber === t.tableNumber;
          const showScoring = isMyTable || expandedScoring.has(t.tableNumber);
          const tableResults = results.filter(
            (r) => r.roundNumber === currentRound && r.tableNumber === t.tableNumber,
          );
          const entered = tableResults.length;
          const total = t.deals.length;

          return (
            <div
              key={t.tableNumber}
              className={`glass-panel rounded-2xl border overflow-hidden ${
                isMyTable ? "border-primary/30" : t.isBye ? "border-yellow-500/20" : "border-white/10"
              }`}
            >
              <div className="flex items-center justify-between px-5 py-3 bg-secondary/40 border-b border-white/5">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-primary/20 flex items-center justify-center border border-primary/30">
                    <span className="font-mono font-bold text-primary text-sm">{t.tableNumber}</span>
                  </div>
                  <span className="font-semibold text-foreground">{tableNames[String(t.tableNumber)] || t.tableName}</span>
                  {isMyTable && (
                    <span className="text-xs text-primary/80 border border-primary/30 bg-primary/10 px-2 py-0.5 rounded flex items-center gap-1">
                      <MapPin className="h-3 w-3" /> Twój stół
                    </span>
                  )}
                  {t.isBye && <span className="text-xs text-yellow-400 border border-yellow-500/30 bg-yellow-500/10 px-2 py-0.5 rounded">niekompletny</span>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-xs font-medium ${entered === total ? "text-green-400" : "text-muted-foreground"}`}>
                    {entered}/{total} wpisanych
                  </span>
                  <button
                    onClick={() => toggleScoring(t.tableNumber)}
                    className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded"
                    title={showScoring ? "Ukryj" : "Wpisz wyniki"}
                  >
                    {showScoring ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {isIndividual ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-white/5">
                  {([
                    { label: "N", name: "Północ", player: t.nsPair[0], cls: "text-blue-400" },
                    { label: "S", name: "Południe", player: t.nsPair[1], cls: "text-sky-400" },
                    { label: "E", name: "Wschód", player: t.ewPair[0], cls: "text-orange-400" },
                    { label: "W", name: "Zachód", player: t.ewPair[1], cls: "text-amber-400" },
                  ] as const).map(({ label, name, player, cls }) => (
                    <div key={label} className="p-4">
                      <div className={`text-xs font-bold uppercase tracking-widest mb-2 ${cls}`}>{label} ({name})</div>
                      {player ? (
                        <div className="text-sm font-medium text-foreground">
                          {player.fullName}{player.nickname ? <span className="text-xs text-muted-foreground ml-1">({player.nickname})</span> : null}
                        </div>
                      ) : (
                        <p className="text-muted-foreground text-sm italic">Brak</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/5">
                  <div className="p-4">
                    <div className="text-xs font-bold uppercase tracking-widest text-blue-400 mb-2">NS (Północ–Południe)</div>
                    {t.nsPair.length === 0 ? (
                      <p className="text-muted-foreground text-sm italic">Brak</p>
                    ) : (
                      <ul className="space-y-1">
                        {t.nsPair.map((p, i) => (
                          <li key={i} className="text-sm font-medium text-foreground">
                            {p.fullName}{p.nickname ? <span className="text-xs text-muted-foreground ml-1">({p.nickname})</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="p-4">
                    <div className="text-xs font-bold uppercase tracking-widest text-orange-400 mb-2">EW (Wschód–Zachód)</div>
                    {t.ewPair.length === 0 ? (
                      <p className="text-muted-foreground text-sm italic">Brak</p>
                    ) : (
                      <ul className="space-y-1">
                        {t.ewPair.map((p, i) => (
                          <li key={i} className="text-sm font-medium text-foreground">
                            {p.fullName}{p.nickname ? <span className="text-xs text-muted-foreground ml-1">({p.nickname})</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              <div className={`border-t border-white/5 ${showScoring ? "bg-secondary/20 p-4 space-y-3" : "px-5 pb-4 pt-2 bg-secondary/20"}`}>
                {showScoring ? (
                  <>
                    <div className="text-xs text-muted-foreground font-medium uppercase tracking-wider mb-2">Wpisywanie wyników</div>
                    {scoringMode === "rubber" && (() => {
                      const allTableResults = results
                        .filter((r) => r.tableNumber === t.tableNumber)
                        .sort((a, b) => a.absoluteBoardNumber - b.absoluteBoardNumber);
                      const belowLineScores = allTableResults.map((r) => (r as BoardResult & { nsBelowLine?: number }).nsBelowLine ?? 0);
                      const rubberState = computeRubberGameState(belowLineScores);
                      const vulLabels: Record<string, string> = { none: "Obie po", ns: "NS przed", ew: "EW przed", both: "Obie przed" };
                      const gamesDots = (n: number) => "●".repeat(n) + "○".repeat(1 - n);
                      return (
                        <div className="flex flex-wrap gap-3 items-center bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3 mb-1">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-400">Stan robra</span>
                          <div className="flex items-center gap-2 text-sm">
                            <span className="text-blue-400 font-semibold">NS</span>
                            <span className="font-mono text-foreground">{rubberState.nsPartScore}</span>
                            <span className="text-xs text-muted-foreground">pkt</span>
                            <span className="text-blue-300 text-xs">{gamesDots(rubberState.nsGames)}</span>
                          </div>
                          <span className="text-muted-foreground text-xs">vs</span>
                          <div className="flex items-center gap-2 text-sm">
                            <span className="text-orange-400 font-semibold">EW</span>
                            <span className="font-mono text-foreground">{rubberState.ewPartScore}</span>
                            <span className="text-xs text-muted-foreground">pkt</span>
                            <span className="text-orange-300 text-xs">{gamesDots(rubberState.ewGames)}</span>
                          </div>
                          <span className="ml-auto text-xs font-medium text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/20">
                            {vulLabels[rubberState.vulnerability] ?? "Obie po"}
                          </span>
                        </div>
                      );
                    })()}
                    {t.deals.map((d) => {
                      const existingResult = tableResults.find((r) => r.absoluteBoardNumber === d.absoluteBoardNumber);
                      return (
                        <DealResultEntry
                          key={d.absoluteBoardNumber}
                          deal={d}
                          tournamentId={tournamentId}
                          roundNumber={currentRound}
                          tableNumber={t.tableNumber}
                          existingResult={existingResult}
                          onSaved={handleSavedAdvance(t.tableNumber)}
                          scoringMode={scoringMode}
                          registerRef={registerDealRef(t.tableNumber)}
                        />
                      );
                    })}
                    {tapeNotice && tapeNotice.table === t.tableNumber && (
                      <div className="flex items-center gap-2 text-xs text-primary bg-primary/10 border border-primary/30 rounded-lg px-3 py-2 animate-pulse">
                        <ArrowDownToLine className="h-3.5 w-3.5" />
                        Przewijam do rozdania #{tapeNotice.nextBoard}…
                      </div>
                    )}
                    {entered === total && (
                      <div className="flex items-center gap-2 text-xs text-green-300 bg-green-500/10 border border-green-500/30 rounded-lg px-3 py-2">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Wszystkie {total} rozdań przy tym stole jest wpisanych. Czekajcie na zakończenie rundy.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {t.deals.map((d) => {
                      const existingResult = tableResults.find((r) => r.absoluteBoardNumber === d.absoluteBoardNumber);
                      return (
                        <div
                          key={d.dealNumber}
                          className={`rounded-lg px-3 py-1.5 text-xs flex items-center gap-2 border ${
                            existingResult
                              ? "bg-green-500/10 border-green-500/20"
                              : "bg-secondary/60 border-white/5"
                          }`}
                        >
                          {existingResult && <CheckCircle2 className="h-3 w-3 text-green-400" />}
                          <span className="font-mono text-muted-foreground">#{d.absoluteBoardNumber}</span>
                          <span className="text-foreground font-medium">Rozdaje: <span className="text-primary font-bold">{d.dealer}</span></span>
                          {existingResult && (
                            <>
                              <span className={`font-mono font-bold ${existingResult.nsScore >= 0 ? "text-blue-400" : "text-orange-400"}`}>
                                {nsScoreLabel(existingResult.nsScore)}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TournamentView({ code }: { code: string }) {
  const queryClient = useQueryClient();
  const { data: tournament, isLoading, isError, refetch, isFetching } = useJoinTournament(code);
  const selfJoinMutation = useSelfJoinTournament();
  const { data: resultsData } = useGetTournamentResults(tournament?.id ?? "", {
    query: { enabled: !!tournament?.id && tournament.status !== "draft" && tournament.scoringMode !== "cross_imp", queryKey: getTournamentResultsQueryKey(tournament?.id ?? "") },
  });

  const { data: standingsData } = useGetTournamentStandings(tournament?.id ?? "", {
    query: {
      enabled: !!tournament?.id && tournament.status !== "draft" && tournament.scoringMode !== "cross_imp" && (tournament.scoringMode === "imp_table" || tournament.scoringMode === "rubber"),
      refetchInterval: tournament?.status === "active" ? 15_000 : false,
      queryKey: getTournamentStandingsQueryKey(tournament?.id ?? ""),
    },
  });

  const handleSelfJoin = () => {
    selfJoinMutation.mutate({ code }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getJoinTournamentQueryKey(code) });
        if (tournament?.id) {
          queryClient.invalidateQueries({ queryKey: getGetDuplicateStateQueryKey(tournament.id) });
          queryClient.invalidateQueries({ queryKey: getGetTournamentQueryKey(tournament.id) });
        }
      },
    });
  };

  const handleResultSaved = () => {
    if (tournament?.id) {
      queryClient.invalidateQueries({ queryKey: getTournamentResultsQueryKey(tournament.id) });
      queryClient.invalidateQueries({ queryKey: getTournamentStandingsQueryKey(tournament.id) });
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-48 rounded-2xl bg-secondary/20 animate-pulse border border-white/5" />
        ))}
      </div>
    );
  }

  if (isError || !tournament) {
    return (
      <div className="glass-panel rounded-3xl p-12 text-center">
        <div className="h-16 w-16 rounded-full bg-destructive/20 flex items-center justify-center mx-auto mb-4">
          <Hash className="h-8 w-8 text-destructive" />
        </div>
        <h3 className="text-xl font-bold mb-2 text-foreground">Nie znaleziono turnieju</h3>
        <p className="text-muted-foreground">
          Kod <span className="font-mono font-bold text-primary">{code}</span> jest nieprawidłowy lub turniej już się zakończył.
        </p>
        <Link href="/stol">
          <Button variant="outline" className="mt-6">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć
          </Button>
        </Link>
      </div>
    );
  }

  const formatLabel = (f: string) => {
    if (f === "pairs") return "Pary";
    if (f === "individual") return "Indywidualny";
    return f;
  };

  const scoringLabel = (s: string) => {
    if (s === "imp_table") return "IMP stołowe";
    if (s === "matchpoints") return "Maxy";
    if (s === "rubber") return "Robrowy";
    if (s === "cross_imp") return "Cross-IMP (indywidualny)";
    return s;
  };

  const statusLabel = (s: string) => {
    if (s === "active") return "Aktywny";
    if (s === "draft") return "Szkic";
    if (s === "finished") return "Zakończony";
    return s;
  };

  const isActive = tournament.status === "active";
  const currentRound = tournament.currentRound ?? 1;
  const tableNamesMap = (tournament.tableNames ?? {}) as Record<string, string>;
  const myPlayerId = tournament.myPlayerId ?? null;
  const myTableNumber = tournament.myTableNumber ?? null;
  const amIRegistered = !!myPlayerId;
  const allResults = resultsData?.results ?? [];

  const tables: Map<number, { ns: { fullName: string; nickname?: string | null; playerId: string }[]; ew: { fullName: string; nickname?: string | null; playerId: string }[] }> = new Map();
  for (let i = 1; i <= tournament.tableCount; i++) {
    tables.set(i, { ns: [], ew: [] });
  }
  for (const tp of tournament.players) {
    if (tp.tableNumber) {
      const table = tables.get(tp.tableNumber) ?? { ns: [], ew: [] };
      const entry = { fullName: tp.player?.fullName ?? "?", nickname: tp.player?.nickname, playerId: tp.playerId };
      if (tp.side === "NS") table.ns.push(entry);
      else if (tp.side === "EW") table.ew.push(entry);
      else table.ns.push(entry);
      tables.set(tp.tableNumber, table);
    }
  }

  return (
    <div>
      <div className="glass-panel rounded-3xl p-8 mb-8 relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground mb-2">{tournament.name}</h1>
            <div className="flex flex-wrap gap-3 text-sm">
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                Format: <span className="font-medium text-foreground">{formatLabel(tournament.format)}</span>
              </span>
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                Punktacja: <span className="font-medium text-foreground">{scoringLabel(tournament.scoringMode)}</span>
              </span>
              {tournament.scoringMode !== "cross_imp" && (
                <span className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-300 rounded-lg px-3 py-1.5">Zasady historyczne — bez przeliczania</span>
              )}
              <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5">
                {tournament.tableCount} stołów · {tournament.roundCount} rund · {tournament.dealsPerRound} rozdań
              </span>
              <span className={`rounded-lg px-3 py-1.5 font-medium ${
                tournament.status === "active"
                  ? "bg-green-500/20 text-green-400 border border-green-500/20"
                  : tournament.status === "finished"
                  ? "bg-secondary/50 border border-white/5 text-muted-foreground"
                  : "bg-secondary/50 border border-white/5 text-muted-foreground"
              }`}>
                {statusLabel(tournament.status)}
              </span>
              {isActive && (
                <span className="bg-primary/10 border border-primary/20 rounded-lg px-3 py-1.5 text-primary font-medium">
                  Runda {currentRound}/{tournament.roundCount}
                </span>
              )}
              {resultsData && (
                <span className="bg-secondary/50 border border-white/5 rounded-lg px-3 py-1.5 text-muted-foreground">
                  Wyniki: <span className="font-medium text-foreground">{resultsData.progress.entered}/{resultsData.progress.total}</span>
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="bg-primary/10 border border-primary/20 rounded-xl px-5 py-3 text-center">
              <div className="text-xs text-primary/70 uppercase tracking-wider mb-0.5">Kod</div>
              <div className="font-mono text-xl font-bold text-primary tracking-widest">{tournament.joinCode}</div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => refetch()} isLoading={isFetching} title="Odśwież">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {!amIRegistered ? (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-cyan-500/30 bg-cyan-500/5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <UserPlus className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="font-bold text-foreground">Nie jesteś jeszcze uczestnikiem</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Dołącz do turnieju, żeby organizator mógł przypisać Ci miejsce przy stole.
                </p>
              </div>
            </div>
            <Button onClick={handleSelfJoin} isLoading={selfJoinMutation.isPending} className="shrink-0">
              <UserPlus className="h-4 w-4 mr-2" />
              Dołącz do turnieju
            </Button>
          </div>
          {selfJoinMutation.isError && (
            <p className="mt-3 text-sm text-destructive">Nie udało się dołączyć. Spróbuj ponownie.</p>
          )}
        </div>
      ) : myTableNumber === null ? (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-yellow-500/30 bg-yellow-500/5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-yellow-500/20 border border-yellow-500/30 flex items-center justify-center shrink-0">
              <UserCheck className="h-5 w-5 text-yellow-400" />
            </div>
            <div>
              <h3 className="font-bold text-foreground">Jesteś na liście uczestników</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Czekasz na przypisanie do stołu przez organizatora. Odśwież stronę, żeby zobaczyć aktualizacje.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-8 glass-panel rounded-2xl p-6 border border-primary/30 bg-primary/5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center shrink-0">
              <MapPin className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h3 className="font-bold text-foreground">Twoje miejsce: Stół {myTableNumber}</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Twój stół jest oznaczony i rozwinięty poniżej do wpisywania wyników.
              </p>
            </div>
          </div>
        </div>
      )}

      {tournament.scoringMode === "cross_imp" ? (
        amIRegistered || tournament.status !== "draft" ? <DuplicateTournamentPanel tournamentId={tournament.id} players={tournament.players} /> : null
      ) : (<>
      {isActive && (
        <RoundInfoPanel
          tournamentId={tournament.id}
          currentRound={currentRound}
          tableNames={tableNamesMap}
          myTableNumber={myTableNumber}
          results={allResults}
          onResultSaved={handleResultSaved}
          scoringMode={tournament.scoringMode}
        />
      )}

      <div className="flex items-center gap-3 mb-6">
        <Users className="h-5 w-5 text-muted-foreground" />
        <h2 className="text-xl font-bold text-foreground">
          {isActive ? "Stałe rozmieszczenie (NS)" : `Rozmieszczenie przy stołach (${tournament.players.filter((p) => p.tableNumber).length} z ${tournament.players.length} graczy)`}
        </h2>
      </div>

      {isActive && (
        <p className="text-sm text-muted-foreground mb-4">
          Poniżej widoczne są stałe miejsca NS. W każdej rundzie para EW rotuje do następnego stołu (plan powyżej).
        </p>
      )}

      {tables.size === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-muted-foreground">
          Gracze nie zostali jeszcze przypisani do stołów.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {Array.from(tables.entries()).map(([tableNum, { ns, ew }]) => (
            <TableCard
              key={tableNum}
              tableNumber={tableNum}
              tableName={tableNamesMap[String(tableNum)]}
              ns={ns}
              ew={ew}
              isHighlighted={myTableNumber === tableNum}
              myPlayerId={myPlayerId}
            />
          ))}
        </div>
      )}

      {tournament.players.filter((p) => !p.tableNumber).length > 0 && (
        <div className="mt-8 glass-panel rounded-2xl p-6 border border-white/10">
          <h3 className="font-bold mb-4 text-muted-foreground">Bez przypisanego stołu</h3>
          <div className="flex flex-wrap gap-2">
            {tournament.players
              .filter((p) => !p.tableNumber)
              .map((tp) => {
                const isMe = myPlayerId === tp.playerId;
                return (
                  <span
                    key={tp.id}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium border ${isMe ? "bg-primary/20 text-primary border-primary/30" : "bg-secondary/50 text-foreground border-white/5"}`}
                  >
                    {tp.player?.fullName}
                    {isMe && " (ty)"}
                  </span>
                );
              })}
          </div>
        </div>
      )}

      {/* Ranking section for IMP and rubber tournaments */}
      {(tournament.scoringMode === "imp_table" || tournament.scoringMode === "rubber") && tournament.status !== "draft" && (
        <div className="mt-10">
          <div className="flex items-center gap-3 mb-5">
            <BarChart3 className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-xl font-bold text-foreground">Ranking</h2>
            {tournament.status === "finished" && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
                <Trophy className="h-3.5 w-3.5" />
                Wyniki finalne
              </span>
            )}
            {tournament.status === "active" && (
              <span className="text-xs text-muted-foreground">Odświeżanie co 15 sek.</span>
            )}
          </div>

          {!standingsData || standingsData.standings.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center border border-white/10">
              <BarChart3 className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-40" />
              <p className="text-muted-foreground text-sm">Ranking pojawi się po wpisaniu pierwszych wyników.</p>
            </div>
          ) : (
            <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-secondary/40">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-10">#</th>
                    {standingsData.format !== "individual" && (
                      <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-16">St.</th>
                    )}
                    {standingsData.format !== "individual" && (
                      <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-14">Str.</th>
                    )}
                    <th className="px-3 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Gracze</th>
                    <th className="px-3 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider pr-4">IMP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {standingsData.standings.map((entry: StandingEntry, idx) => {
                    const myTp = myPlayerId ? tournament.players.find((tp) => tp.playerId === myPlayerId) : null;
                    const isMe = myPlayerId
                      ? entry.side === "individual"
                        ? entry.playerId === myPlayerId
                        : myTp != null &&
                          entry.pairId ===
                            `${myTp.side === "NS" ? "ns" : "ew"}-${myTp.tableNumber}`
                      : false;
                    const medalColors = ["text-amber-400", "text-slate-300", "text-amber-600"];
                    return (
                      <tr
                        key={entry.pairId}
                        className={`transition-colors ${isMe ? "bg-primary/5" : idx === 0 ? "bg-amber-500/5" : "hover:bg-white/[0.02]"}`}
                      >
                        <td className="px-4 py-3">
                          {entry.rank <= 3 ? (
                            <Medal className={`h-4 w-4 ${medalColors[entry.rank - 1]}`} />
                          ) : (
                            <span className="font-mono text-muted-foreground text-xs">{entry.rank}</span>
                          )}
                        </td>
                        {standingsData.format !== "individual" && (
                          <td className="px-3 py-3">
                            <span className="text-xs text-muted-foreground font-mono">{entry.homeTable}</span>
                          </td>
                        )}
                        {standingsData.format !== "individual" && (
                          <td className="px-3 py-3">
                            <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                              entry.side === "NS" ? "bg-blue-500/15 text-blue-300" : "bg-orange-500/15 text-orange-300"
                            }`}>
                              {entry.side}
                            </span>
                          </td>
                        )}
                        <td className="px-3 py-3">
                          <div className="flex flex-col gap-0.5">
                            {entry.players.map((p, pi) => (
                              <span key={pi} className={`font-medium ${isMe ? "text-primary" : "text-foreground"}`}>
                                {p.fullName}
                                {p.nickname && <span className="text-muted-foreground font-normal text-xs"> ({p.nickname})</span>}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right pr-4">
                          <span className={`font-mono font-bold ${
                            entry.totalImps > 0 ? "text-green-400" :
                            entry.totalImps < 0 ? "text-red-400" : "text-muted-foreground"
                          }`}>
                            {entry.totalImps > 0 ? `+${entry.totalImps}` : entry.totalImps}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      </>)}
    </div>
  );
}

export default function TableViewPage() {
  const [, params] = useRoute("/stol/:code");
  const urlCode = params?.code?.toUpperCase() ?? "";
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const logoutMutation = useLogout();

  const [inputCode, setInputCode] = useState("");
  const [submittedCode, setSubmittedCode] = useState(urlCode);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = inputCode.trim().toUpperCase();
    if (c.length >= 4) setSubmittedCode(c);
  };

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        queryClient.clear();
        setLocation("/");
      },
    });
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-white/5 bg-background/80 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-primary to-cyan-400 flex items-center justify-center shadow-lg shadow-primary/20">
              <span className="text-white text-base font-bold">♣</span>
            </div>
            <div>
              <span className="font-display font-bold text-lg text-foreground">BrydżTurniej</span>
              <span className="text-muted-foreground text-sm ml-2">/ Widok stołu</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => setLocation("/home")}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Wróć
            </Button>
            <span className="text-sm text-muted-foreground hidden sm:block">{user?.fullName}</span>
            <Button variant="ghost" size="sm" onClick={handleLogout} isLoading={logoutMutation.isPending}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-8 py-12">
        {!submittedCode ? (
          <div className="max-w-md mx-auto">
            <div className="glass-panel rounded-3xl p-10 text-center">
              <div className="h-20 w-20 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-6">
                <Hash className="h-10 w-10 text-primary" />
              </div>
              <h2 className="text-2xl font-bold text-foreground mb-2">Dołącz do turnieju</h2>
              <p className="text-muted-foreground mb-8">
                Wpisz kod turnieju otrzymany od organizatora, aby zobaczyć rozmieszczenie graczy.
              </p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                  placeholder="np. ABCD12"
                  className="text-center font-mono text-xl tracking-widest h-14 text-2xl"
                  maxLength={8}
                  autoFocus
                />
                <Button type="submit" className="w-full" disabled={inputCode.trim().length < 4}>
                  Sprawdź stół
                </Button>
              </form>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <button
                onClick={() => setSubmittedCode("")}
                className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Wpisz inny kod
              </button>
            </div>
            <TournamentView code={submittedCode} />
          </>
        )}
      </div>
    </div>
  );
}
