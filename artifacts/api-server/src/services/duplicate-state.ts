import { db, tournamentsTable, tournamentPlayersTable, playersTable, duplicateBoardsTable, duplicateResultsTable, tournamentRoundsTable, roundTableAssignmentsTable, boardResultChangesTable } from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import { crossImps } from "@workspace/bridge-core";

export type Executor = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;
export class TournamentError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const fail = (status: number, message: string): never => { throw new TournamentError(status,message); };

export async function getRoster(tx: Executor, id: string) {
  return tx.select({ playerId: playersTable.id, name: playersTable.fullName, userId: playersTable.userId, email:playersTable.email,
    tableNumber:tournamentPlayersTable.tableNumber, side:tournamentPlayersTable.side })
    .from(tournamentPlayersTable).innerJoin(playersTable, eq(playersTable.id,tournamentPlayersTable.playerId))
    .where(eq(tournamentPlayersTable.tournamentId,id));
}

/** Snapshot is derived afresh; no stored IMP totals can become stale after corrections. */
export async function duplicateState(tx: Executor, id: string, userId: string) {
  const [t] = await tx.select().from(tournamentsTable).where(eq(tournamentsTable.id,id));
  if (!t || t.scoringMode!=="cross_imp") return fail(404,"Turniej porównawczy nie istnieje");
  const roster = await getRoster(tx,id);
  const isOrganizer = t.organizerId===userId;
  const myPlayerIds = roster.filter(p=>p.userId===userId).map(p=>p.playerId);
  if (!isOrganizer && !myPlayerIds.length) return fail(403,"Dołącz do turnieju, aby zobaczyć jego przebieg");
  const boards = await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,id)).orderBy(duplicateBoardsTable.boardNumber);
  const results = await tx.select().from(duplicateResultsTable).where(eq(duplicateResultsTable.tournamentId,id));
  const rounds = await tx.select().from(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId,id));
  const roundMap = new Map(rounds.map(r=>[r.id,r.roundNumber]));
  const assignments = rounds.length ? await tx.select().from(roundTableAssignmentsTable).where(inArray(roundTableAssignmentsTable.roundId,rounds.map(r=>r.id))) : [];
  const boardMap = new Map(boards.map(b=>[b.id,b]));
  const impMap = crossImps(results);
  const boardRound = (number: number) => Math.ceil(number/t.dealsPerRound);
  const seats = assignments.map(a=>({
    roundNumber: roundMap.get(a.roundId)!, tableNumber:a.tableNumber,
    N:a.nsPlayer1Id!, S:a.nsPlayer2Id!, E:a.ewPlayer1Id!, W:a.ewPlayer2Id!,
    ready:boards.filter(b=>boardRound(b.boardNumber)===roundMap.get(a.roundId)).every(b=>results.some(r=>r.boardId===b.id && r.tableNumber===a.tableNumber)),
  }));
  const buckets = new Map(roster.map(p=>[p.playerId,{
    playerId:p.playerId,name:p.name,rank:0,totalImps:0,averageImps:null as number|null,played:0,evaluated:0,
    declared:0,made:0,defended:0,passed:0,nsImps:0,ewImps:0,nsEvaluated:0,ewEvaluated:0,
  }]));
  const seatMap = new Map(seats.map(s=>[`${s.roundNumber}-${s.tableNumber}`,s]));
  for (const r of results) {
    if (r.status==="interrupted") continue;
    const seat = seatMap.get(`${r.roundNumber}-${r.tableNumber}`);
    if (!seat) throw new Error("Brak przydziału dla zapisanego wyniku");
    const nsImp = impMap.get(r.id) ?? null;
    for (const direction of ["N","S","E","W"] as const) {
      const bucket = buckets.get(seat[direction]);
      if (!bucket) throw new Error("Nieznany uczestnik wyniku");
      const ns = direction==="N" || direction==="S";
      bucket.played++;
      if (r.status==="passed_out") bucket.passed++;
      if (r.status==="played") {
        if (direction===r.declarer) { bucket.declared++; if (r.tricks! >= r.level!+6) bucket.made++; }
        else if (ns !== (r.declarer==="N" || r.declarer==="S")) bucket.defended++;
      }
      if (nsImp!==null) {
        const imp = ns ? nsImp : -nsImp;
        bucket.totalImps+=imp; bucket.evaluated++;
        if (ns) { bucket.nsImps+=imp; bucket.nsEvaluated++; }
        else { bucket.ewImps+=imp; bucket.ewEvaluated++; }
      }
    }
  }
  const standings = [...buckets.values()].sort((a,b)=>b.totalImps-a.totalImps || a.name.localeCompare(b.name,"pl"));
  for (let i=0;i<standings.length;i++) {
    const entry = standings[i];
    entry.rank = i>0 && Math.abs(entry.totalImps-standings[i-1].totalImps)<1e-9 ? standings[i-1].rank : i+1;
    entry.averageImps = entry.evaluated ? entry.totalImps/entry.evaluated : null;
  }
  const visibleResults = results.filter(r=>isOrganizer || t.status==="finished" || (r.roundNumber<=(t.currentRound ?? 0) && (() => {
    const s=seatMap.get(`${r.roundNumber}-${r.tableNumber}`);
    return s && [s.N,s.S,s.E,s.W].some(p=>myPlayerIds.includes(p));
  })()));
  const history = await tx.select().from(boardResultChangesTable).where(eq(boardResultChangesTable.tournamentId,id)).orderBy(boardResultChangesTable.createdAt);
  const serializeAudit = (h:typeof history[number])=>({reason:h.reason,createdAt:h.createdAt.toISOString(),oldData:h.oldData,newData:h.newData});
  const currentRound = t.currentRound ?? 1;
  return {
    tournamentId:id,status:t.status,currentRound,roundCount:t.roundCount,dealsPerRound:t.dealsPerRound,isOrganizer,myPlayerIds,
    boards:boards.map(b=>({id:b.id,boardNumber:b.boardNumber,roundNumber:boardRound(b.boardNumber),dealer:b.dealer,vulnerability:b.vulnerability,
      ...((isOrganizer && t.status==="draft") || t.status==="finished" ? {hands:b.hands} : {})})),
    seats,
    results:visibleResults.map(r=>({...r,updatedAt:r.updatedAt.toISOString(),boardNumber:boardMap.get(r.boardId)!.boardNumber,
      nsImps:isOrganizer || t.status==="finished" || r.status==="passed_out" ? impMap.get(r.id) ?? null : null,
      history:history.filter(h=>h.resultId===r.id).map(serializeAudit)})),
    standingsVisible:isOrganizer || t.status==="finished",
    standings:isOrganizer || t.status==="finished" ? standings : [],
    audit:isOrganizer ? history.map(serializeAudit) : [],
    allReady:seats.filter(s=>s.roundNumber===currentRound).length===t.tableCount && seats.filter(s=>s.roundNumber===currentRound).every(s=>s.ready),
    provisional:t.status!=="finished" || results.some(r=>r.status==="played" && impMap.get(r.id)===null),
  };
}

export async function tournamentAccess(tx: Executor, id: string, userId: string, lock=false) {
  const query = tx.select().from(tournamentsTable).where(eq(tournamentsTable.id,id));
  const [t] = await (lock ? query.for("update") : query);
  if (!t) return fail(404,"Turniej nie istnieje");
  if (t.organizerId!==userId && !(await getRoster(tx,id)).some(p=>p.userId===userId)) return fail(403,"Brak dostępu do turnieju");
  return t;
}

export async function auditChange(tx: Executor, t: typeof tournamentsTable.$inferSelect, userId:string, resultId:string, boardNumber:number, roundNumber:number, tableNumber:number, reason:string, oldData:object, newData:object) {
  await tx.insert(boardResultChangesTable).values({tournamentId:t.id,resultId,absoluteBoardNumber:boardNumber,roundNumber,tableNumber,
    changedByUserId:userId,reason,oldData,newData});
}
