import type { DuplicateBoard } from "@workspace/api-client-react";
import { SUIT_SYMBOL, SUIT_TONE, VUL_LABEL, groupHand } from "./duplicate-utils";

function Hand({ label, cards, vul }: { label: string; cards: string[]; vul: boolean }) {
  const g = groupHand(cards);
  return (
    <div className="bg-secondary/40 border border-white/5 rounded-lg px-3 py-2 min-w-[132px]">
      <div className={`text-[10px] font-bold uppercase tracking-widest mb-1 ${vul ? "text-red-400" : "text-muted-foreground"}`}>{label}</div>
      {(["S", "H", "D", "C"] as const).map((s) => (
        <div key={s} className="font-mono text-xs leading-5 flex gap-1.5">
          <span className={`${SUIT_TONE[s]} w-3`}>{SUIT_SYMBOL[s]}</span>
          <span className="text-foreground">{g[s].length ? g[s].join(" ") : "—"}</span>
        </div>
      ))}
    </div>
  );
}

/** Renders only when the server actually returned hands for this board. */
export function HandDiagram({ board }: { board: DuplicateBoard }) {
  const h = board.hands;
  if (!h) return null;
  const nsVul = board.vulnerability === "ns" || board.vulnerability === "both";
  const ewVul = board.vulnerability === "ew" || board.vulnerability === "both";
  return (
    <div className="grid grid-cols-3 gap-2 items-center justify-items-center py-2" data-testid={`hands-board-${board.boardNumber}`}>
      <div />
      <Hand label={`N${board.dealer === "N" ? " · rozdaje" : ""}`} cards={h.N} vul={nsVul} />
      <div />
      <Hand label={`W${board.dealer === "W" ? " · rozdaje" : ""}`} cards={h.W} vul={ewVul} />
      <div className="text-center text-[10px] text-muted-foreground uppercase tracking-wider">
        <div className="font-mono text-lg text-primary font-bold">{board.boardNumber}</div>
        {VUL_LABEL[board.vulnerability]}
      </div>
      <Hand label={`E${board.dealer === "E" ? " · rozdaje" : ""}`} cards={h.E} vul={ewVul} />
      <div />
      <Hand label={`S${board.dealer === "S" ? " · rozdaje" : ""}`} cards={h.S} vul={nsVul} />
      <div />
    </div>
  );
}
