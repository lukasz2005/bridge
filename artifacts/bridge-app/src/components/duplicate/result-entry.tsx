import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSaveDuplicateResult, useDeleteDuplicateResult } from "@workspace/api-client-react";
import type { DuplicateBoard, DuplicateResult, DuplicateResultInput } from "@workspace/api-client-react";
import { calculateBridgeScore } from "@workspace/bridge-core";
import type { Direction, Doubled, Suit } from "@workspace/bridge-core";
import { AlertCircle, CheckCircle2, Circle, History, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  SUIT_SYMBOL, SUIT_TONE, VUL_LABEL, apiErrorMessage, auditSummary, fmtImps, fmtScore,
  invalidateDuplicate, resultSummary,
} from "./duplicate-utils";

type Mode = "played" | "passed_out" | "interrupted";

const chip = (on: boolean) =>
  `h-9 min-w-9 px-2.5 rounded-lg text-sm font-bold border transition-all ${
    on ? "bg-primary text-white border-primary shadow-lg shadow-primary/20" : "bg-secondary/50 text-muted-foreground border-white/10 hover:border-white/30 hover:text-foreground"
  }`;

export function ResultEntry({
  tournamentId, board, tableNumber, result, canEdit, isOrganizer, isActive,
}: {
  tournamentId: string;
  board: DuplicateBoard;
  tableNumber: number;
  result?: DuplicateResult;
  canEdit: boolean;
  isOrganizer: boolean;
  isActive: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const save = useSaveDuplicateResult();
  const del = useDeleteDuplicateResult();

  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<Mode>((result?.status as Mode) ?? "played");
  const [level, setLevel] = useState<number | null>(result?.level ?? null);
  const [suit, setSuit] = useState<Suit | null>((result?.suit as Suit) ?? null);
  const [doubled, setDoubled] = useState<Doubled>((result?.doubled as Doubled) ?? "none");
  const [declarer, setDeclarer] = useState<Direction | null>((result?.declarer as Direction) ?? null);
  const [tricks, setTricks] = useState<number | null>(result?.tricks ?? null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");

  const open = editing || (!result && canEdit);
  const isCorrection = !!result;
  const beginEdit = () => {
    // Polling can update the saved result while this card stays mounted. Start
    // from that latest value, but never overwrite an already-open dirty form.
    if (!result) return;
    setMode(result.status);
    setLevel(result.level ?? null);
    setSuit((result.suit as Suit) ?? null);
    setDoubled((result.doubled as Doubled) ?? "none");
    setDeclarer((result.declarer as Direction) ?? null);
    setTricks(result.tricks ?? null);
    setReason("");
    setError(null);
    setEditing(true);
  };

  let preview: number | null = null;
  if (mode === "played" && level && suit && declarer && tricks !== null) {
    try {
      preview = calculateBridgeScore(level, suit, doubled, declarer, tricks - level - 6, board.vulnerability);
    } catch {
      preview = null;
    }
  }
  if (mode === "passed_out") preview = 0;

  const ready = mode === "played" ? preview !== null : true;
  const reasonOk = !isCorrection && mode !== "interrupted" ? true : reason.trim().length >= 3;

  const submit = () => {
    setError(null);
    if (!reasonOk) {
      setError(isCorrection ? "Korekta wymaga powodu (min. 3 znaki)." : "Przerwanie wymaga powodu (min. 3 znaki).");
      return;
    }
    const data: DuplicateResultInput = { boardId: board.id, tableNumber, status: mode };
    if (mode === "played") Object.assign(data, { level: level!, suit: suit!, doubled, declarer: declarer!, tricks: tricks! });
    if (reason.trim()) data.reason = reason.trim();
    save.mutate(
      { id: tournamentId, data },
      {
        onSuccess: () => {
          invalidateDuplicate(qc, tournamentId);
          setEditing(false);
          setReason("");
          toast({ title: `Rozdanie ${board.boardNumber}, stół ${tableNumber}: zapisane` });
        },
        onError: (err) => setError(apiErrorMessage(err, "Nie udało się zapisać wyniku.")),
      },
    );
  };

  const remove = () => {
    if (!result) return;
    if (deleteReason.trim().length < 3) {
      setError("Usunięcie wymaga powodu (min. 3 znaki).");
      return;
    }
    del.mutate(
      { id: tournamentId, resultId: result.id, data: { reason: deleteReason.trim() } },
      {
        onSuccess: () => {
          invalidateDuplicate(qc, tournamentId);
          setDeleting(false);
          setDeleteReason("");
          toast({ title: "Wynik usunięty, wpis w historii zachowany" });
        },
        onError: (err) => setError(apiErrorMessage(err, "Nie udało się usunąć wyniku.")),
      },
    );
  };

  const header = (
    <div className="flex items-center gap-2 flex-wrap">
      {result ? <CheckCircle2 className="h-4 w-4 text-green-400" /> : <Circle className="h-4 w-4 text-muted-foreground" />}
      <span className="font-mono font-bold text-primary text-sm">#{board.boardNumber}</span>
      <span className="text-xs text-muted-foreground">Rozdaje <b className="text-foreground">{board.dealer}</b></span>
      <span className={`text-xs ${board.vulnerability === "none" ? "text-muted-foreground" : "text-red-400"}`}>{VUL_LABEL[board.vulnerability]}</span>
    </div>
  );

  return (
    <div className={`rounded-xl border ${open ? "border-primary/25 bg-secondary/30" : "border-white/10 bg-secondary/40"}`} data-testid={`result-${board.boardNumber}-t${tableNumber}`}>
      <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
        {header}
        {result && !open && (
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-mono text-sm text-foreground">{resultSummary(result)}</span>
            <span className={`text-xs font-bold ${(result.nsScore ?? 0) >= 0 ? "text-blue-400" : "text-orange-400"}`}>NS {fmtScore(result.nsScore)}</span>
            <span className="text-xs px-2 py-0.5 rounded bg-secondary/70 border border-white/5" title="Cross-IMP dla NS">
              {result.status === "interrupted" ? "nie liczone" : result.nsImps === null ? "czeka na porównanie" : `${fmtImps(result.nsImps)} IMP`}
            </span>
            <button onClick={() => setShowHistory((v) => !v)} className={`p-1 rounded ${showHistory ? "text-primary" : "text-muted-foreground hover:text-foreground"}`} title="Historia zmian" data-testid={`button-history-${result.id}`}>
              <History className="h-3.5 w-3.5" />
            </button>
            {canEdit && (
              <button onClick={beginEdit} className="p-1 rounded text-muted-foreground hover:text-foreground" title="Popraw" data-testid={`button-edit-${result.id}`}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {isOrganizer && isActive && (
              <button onClick={() => setDeleting((v) => !v)} className="p-1 rounded text-muted-foreground hover:text-destructive" title="Usuń wynik" data-testid={`button-delete-${result.id}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        {!result && !canEdit && <span className="text-xs text-muted-foreground italic">brak wyniku</span>}
      </div>

      {deleting && result && (
        <div className="px-4 pb-3 flex gap-2 items-start">
          <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Powód usunięcia (wymagany)" maxLength={280} data-testid="input-delete-reason" />
          <Button size="sm" variant="danger" onClick={remove} isLoading={del.isPending} data-testid="button-confirm-delete">Usuń</Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>Anuluj</Button>
        </div>
      )}

      {showHistory && result && (
        <div className="border-t border-white/10 px-4 py-3 space-y-2">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Historia ({result.history.length})</div>
          {result.history.length === 0 ? (
            <p className="text-xs italic text-muted-foreground">Wpisany raz, bez korekt.</p>
          ) : (
            <ul className="space-y-1.5">
              {result.history.map((h, i) => (
                <li key={i} className="bg-secondary/40 border border-white/5 rounded-lg p-2 text-xs space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="italic text-muted-foreground">„{h.reason}”</span>
                    <span className="text-muted-foreground shrink-0">{new Date(h.createdAt).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })}</span>
                  </div>
                  <div className="font-mono text-[11px]">
                    <span className="text-orange-400 line-through opacity-80">{auditSummary(h.oldData)}</span>
                    <span className="mx-1.5 text-muted-foreground">→</span>
                    <span className="text-blue-400">{auditSummary(h.newData)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/5 pt-3">
          <div className="flex gap-1.5 flex-wrap">
            <button className={chip(mode === "played")} onClick={() => setMode("played")} data-testid="button-mode-played">Rozegrane</button>
            <button className={chip(mode === "passed_out")} onClick={() => setMode("passed_out")} data-testid="button-mode-passed">4 pasy</button>
            {isOrganizer && <button className={chip(mode === "interrupted")} onClick={() => setMode("interrupted")} data-testid="button-mode-interrupted">Przerwane</button>}
          </div>

          {mode === "played" && (
            <>
              <Row label="Poziom">
                {[1, 2, 3, 4, 5, 6, 7].map((l) => (
                  <button key={l} className={chip(level === l)} onClick={() => { setLevel(l); if (tricks === null) setTricks(l + 6); }}>{l}</button>
                ))}
              </Row>
              <Row label="Kolor">
                {(["C", "D", "H", "S", "NT"] as Suit[]).map((s) => (
                  <button key={s} className={`${chip(suit === s)} ${suit === s ? "" : SUIT_TONE[s]}`} onClick={() => setSuit(s)}>{SUIT_SYMBOL[s]}</button>
                ))}
              </Row>
              <Row label="Kontra">
                {(["none", "doubled", "redoubled"] as Doubled[]).map((d) => (
                  <button key={d} className={chip(doubled === d)} onClick={() => setDoubled(d)}>{d === "none" ? "—" : d === "doubled" ? "X" : "XX"}</button>
                ))}
              </Row>
              <Row label="Rozgrywający">
                {(["N", "E", "S", "W"] as Direction[]).map((d) => (
                  <button key={d} className={chip(declarer === d)} onClick={() => setDeclarer(d)}>{d}</button>
                ))}
              </Row>
              <Row label="Lewy rozgrywającego (łącznie)">
                {Array.from({ length: 14 }, (_, n) => (
                  <button key={n} className={`${chip(tricks === n)} min-w-8 px-1.5 ${level && n === level + 6 ? "ring-1 ring-green-500/40" : ""}`} onClick={() => setTricks(n)}>{n}</button>
                ))}
              </Row>
            </>
          )}

          {(isCorrection || mode === "interrupted") && (
            <div className="space-y-1">
              <label className="text-xs uppercase tracking-wider text-yellow-300 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />{isCorrection ? "Powód korekty (wymagany)" : "Powód przerwania (wymagany)"}
              </label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} placeholder="np. błędnie wpisany rozgrywający" data-testid="input-reason" />
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 flex-wrap">
            <div className="text-sm">
              {mode === "interrupted" ? (
                <span className="text-muted-foreground">Rozdanie wyłączone z porównań.</span>
              ) : preview !== null ? (
                <span>Zapis NS: <b className={preview >= 0 ? "text-blue-400" : "text-orange-400"} data-testid="text-preview-score">{fmtScore(preview)}</b>
                  {mode === "played" && level && tricks !== null && <span className="ml-2 text-xs text-muted-foreground">wynik {tricks - level - 6 >= 0 ? "+" : ""}{tricks - level - 6}</span>}
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">Uzupełnij kontrakt i liczbę lew.</span>
              )}
            </div>
            <div className="flex gap-2">
              {result && <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setError(null); }}>Anuluj</Button>}
              <Button size="sm" onClick={submit} disabled={!ready} isLoading={save.isPending} data-testid={`button-save-result-${board.boardNumber}`}>Zapisz</Button>
            </div>
          </div>
        </div>
      )}
      {error && <p className="px-4 pb-3 text-xs text-destructive flex items-center gap-1.5"><AlertCircle className="h-3.5 w-3.5" />{error}</p>}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground mb-1.5 font-medium uppercase tracking-wider">{label}</div>
      <div className="flex gap-1.5 flex-wrap">{children}</div>
    </div>
  );
}
