import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateDuplicateBoard } from "@workspace/api-client-react";
import type { DuplicateBoard, DuplicateBoardInputDealer, DuplicateBoardInputVulnerability } from "@workspace/api-client-react";
import { DIRECTIONS } from "@workspace/bridge-core";
import type { Direction } from "@workspace/bridge-core";
import { AlertCircle } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { DIR_LABEL, VUL_LABEL, apiErrorMessage, handIssues, handsToText, invalidateDuplicate, parseHand } from "./duplicate-utils";

export function BoardEditor({ tournamentId, board, onClose }: { tournamentId: string; board: DuplicateBoard; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const update = useUpdateDuplicateBoard();
  const [dealer, setDealer] = useState<DuplicateBoardInputDealer>(board.dealer);
  const [vul, setVul] = useState<DuplicateBoardInputVulnerability>(board.vulnerability);
  const [text, setText] = useState<Record<Direction, string>>(handsToText(board.hands));
  const [serverError, setServerError] = useState<string | null>(null);

  const parsed = { N: parseHand(text.N), S: parseHand(text.S), E: parseHand(text.E), W: parseHand(text.W) };
  const issues = handIssues(parsed);

  const save = () => {
    setServerError(null);
    update.mutate(
      { id: tournamentId, boardId: board.id, data: { dealer, vulnerability: vul, hands: parsed } },
      {
        onSuccess: () => {
          invalidateDuplicate(qc, tournamentId);
          toast({ title: `Rozdanie ${board.boardNumber} zapisane` });
          onClose();
        },
        onError: (err) => setServerError(apiErrorMessage(err, "Nie udało się zapisać rozdania.")),
      },
    );
  };

  return (
    <Dialog isOpen onClose={onClose} title={`Rozdanie ${board.boardNumber} · runda ${board.roundNumber}`} description="Wpisz karty oddzielone spacjami, np. SA SK H10 D2 C7. Każdy kierunek dostaje dokładnie 13 kart.">
      <div className="space-y-4 mt-5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs uppercase tracking-wider text-muted-foreground mb-1 block">Rozdający</label>
            <Select value={dealer} onChange={(e) => setDealer(e.target.value as DuplicateBoardInputDealer)} options={DIRECTIONS.map((d) => ({ label: `${d} – ${DIR_LABEL[d]}`, value: d }))} data-testid="select-dealer" />
          </div>
          <div>
            <label className="text-xs uppercase tracking-wider text-muted-foreground mb-1 block">Podatność</label>
            <Select value={vul} onChange={(e) => setVul(e.target.value as DuplicateBoardInputVulnerability)} options={Object.entries(VUL_LABEL).map(([value, label]) => ({ value, label }))} data-testid="select-vulnerability" />
          </div>
        </div>
        {DIRECTIONS.map((d) => (
          <div key={d}>
            <div className="flex justify-between text-xs mb-1">
              <span className="uppercase tracking-wider text-muted-foreground">{d} – {DIR_LABEL[d]}</span>
              <span className={`font-mono ${parsed[d].length === 13 ? "text-green-400" : "text-yellow-300"}`}>{parsed[d].length}/13</span>
            </div>
            <textarea
              value={text[d]}
              onChange={(e) => setText({ ...text, [d]: e.target.value })}
              rows={2}
              className="w-full glass-input rounded-lg px-3 py-2 font-mono text-sm text-foreground outline-none"
              data-testid={`input-hand-${d}`}
            />
          </div>
        ))}
        {issues.length > 0 && (
          <ul className="text-xs text-yellow-300 space-y-0.5 bg-yellow-500/5 border border-yellow-500/20 rounded-lg p-3 max-h-28 overflow-auto">
            {issues.slice(0, 8).map((i) => <li key={i}>{i}</li>)}
            {issues.length > 8 && <li>… i {issues.length - 8} więcej</li>}
          </ul>
        )}
        {serverError && (
          <p className="text-xs text-destructive flex items-center gap-1.5"><AlertCircle className="h-3.5 w-3.5" />{serverError}</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>Anuluj</Button>
          <Button onClick={save} disabled={issues.length > 0} isLoading={update.isPending} data-testid="button-save-board">Zapisz rozdanie</Button>
        </div>
      </div>
    </Dialog>
  );
}
