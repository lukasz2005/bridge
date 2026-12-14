import { randomInt } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { tournamentsTable, duplicateBoardsTable, duplicateResultsTable, tournamentRoundsTable, roundTableAssignmentsTable, duplicateBoardInputSchema } from "@workspace/db";
import { calculateBridgeScore, validateConfiguration, validatePairConfiguration, validateHands, DECK, DIRECTIONS, buildMovement, buildMitchellMovement } from "@workspace/bridge-core";
import type { Direction, Suit, Doubled } from "@workspace/bridge-core";
import type { Executor } from "./duplicate-state.js";
import { fail, getRoster, auditChange } from "./duplicate-state.js";
import { vulnerabilityForBoard } from "./vulnerability.js";
import { SaveDuplicateResultBody, UpdateDuplicateBoardBody } from "@workspace/api-zod";

type Tournament = typeof tournamentsTable.$inferSelect;
const DEALER_CYCLE = ["N", "E", "S", "W"] as const;
export function requireOrganizer(t:Tournament,userId:string) { if(t.organizerId!==userId) fail(403,"Tylko organizator może wykonać tę czynność"); }
export function requireDraft(t:Tournament) { if(t.status!=="draft") fail(409,"Rozdania i skład są zablokowane po rozpoczęciu turnieju"); }
function shuffle<T>(items: readonly T[]): T[] {
  const out=[...items];
  for(let i=out.length-1;i>0;i--) { const j=randomInt(i+1); [out[i],out[j]]=[out[j],out[i]]; }
  return out;
}
export async function prepareBoards(tx:Executor,t:Tournament,userId:string) {
  requireOrganizer(t,userId); requireDraft(t);
  const existing=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,t.id));
  if(existing.length) return; // idempotent: never silently regenerate reviewed boards
  const rows=Array.from({length:t.roundCount*t.dealsPerRound},(_,i)=>{
    const deck=shuffle(DECK);
    const hands=Object.fromEntries(DIRECTIONS.map((d,j)=>[d,deck.slice(j*13,j*13+13)])) as Record<Direction,string[]>;
    const vulnerability = t.vulnerabilityMode === "random"
      ? (["none","ns","ew","both"] as const)[randomInt(4)]
      : vulnerabilityForBoard(i + 1, t.vulnerabilityMode);
    return {tournamentId:t.id,boardNumber:i+1,dealer:DEALER_CYCLE[i%4],vulnerability,hands};
  });
  await tx.insert(duplicateBoardsTable).values(rows);
}
export async function editBoard(tx:Executor,t:Tournament,userId:string,boardId:string,body:unknown) {
  requireOrganizer(t,userId); requireDraft(t);
  const parsed=UpdateDuplicateBoardBody.safeParse(body);
  if(!parsed.success) return fail(400,"Sprawdź rozdającego, założenia i 13 kart w każdej ręce");
  const data=duplicateBoardInputSchema.parse(parsed.data);
  if(!validateHands(data.hands)) return fail(400,"Układ musi zawierać 52 różne karty: C/D/H/S oraz 2–10/J/Q/K/A, po 13 w każdej ręce");
  const saved=await tx.update(duplicateBoardsTable).set(data).where(and(eq(duplicateBoardsTable.id,boardId),eq(duplicateBoardsTable.tournamentId,t.id))).returning();
  if(!saved.length) fail(404,"Rozdanie nie istnieje");
}
export async function startDuplicate(tx:Executor,t:Tournament,userId:string) {
  requireOrganizer(t,userId); requireDraft(t);
  const error=t.format==="pairs"
    ? validatePairConfiguration(t.tableCount,t.roundCount)
    : t.format==="individual" ? validateConfiguration(t.tableCount,t.roundCount) : "Ten format turnieju nie jest obsługiwany";
  if(error) return fail(400,error);
  const roster=await getRoster(tx,t.id);
  const needed=t.tableCount*4;
  if(roster.length!==needed || new Set(roster.map(p=>p.playerId)).size!==needed) return fail(400,`Do rozpoczęcia potrzeba dokładnie ${needed} różnych graczy`);
  const boards=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,t.id));
  if(boards.length!==t.roundCount*t.dealsPerRound || boards.some(b=>!validateHands(b.hands))) return fail(400,"Przygotuj i sprawdź wszystkie wspólne rozdania przed startem");
  if(t.format==="pairs") {
    const pairs=new Map<number,{NS:string[];EW:string[]}>();
    for(let table=1;table<=t.tableCount;table++) pairs.set(table,{NS:[],EW:[]});
    for(const player of roster) {
      if(player.tableNumber===null || player.side!=="NS" && player.side!=="EW")
        return fail(400,"Przypisz każdego gracza do stałej pary NS lub EW przy właściwym stole");
      const group=pairs.get(player.tableNumber);
      if(!group) return fail(400,"Para ma nieprawidłowy numer stołu");
      group[player.side].push(player.playerId);
      if(group[player.side].length>2) return fail(400,`Przy stole ${player.tableNumber} strona ${player.side} ma więcej niż dwóch graczy`);
    }
    for(let table=1;table<=t.tableCount;table++) {
      const group=pairs.get(table)!;
      if(group.NS.length!==2 || group.EW.length!==2)
        return fail(400,`Przy stole ${table} przypisz dokładnie po dwóch graczy do par NS i EW`);
    }
    const movement=buildMitchellMovement(t.tableCount,t.roundCount);
    for(let r=0;r<t.roundCount;r++) {
      const [round]=await tx.insert(tournamentRoundsTable).values({tournamentId:t.id,roundNumber:r+1}).returning();
      await tx.insert(roundTableAssignmentsTable).values(movement[r].map(({tableNumber,ewSourceTable})=>{
        const ns=pairs.get(tableNumber)!;
        const ew=pairs.get(ewSourceTable)!;
        return {roundId:round.id,tableNumber,nsPlayer1Id:ns.NS[0],nsPlayer2Id:ns.NS[1],
          ewPlayer1Id:ew.EW[0],ewPlayer2Id:ew.EW[1],ewSourceTable,isByeEw:false};
      }));
    }
  } else {
    const ids=shuffle(roster.map(p=>p.playerId));
    const movement=buildMovement(t.tableCount,t.roundCount);
    for(let r=0;r<t.roundCount;r++) {
      const [round]=await tx.insert(tournamentRoundsTable).values({tournamentId:t.id,roundNumber:r+1}).returning();
      await tx.insert(roundTableAssignmentsTable).values(movement[r].map(({tableNumber,seats:seat})=>
        ({roundId:round.id,tableNumber,nsPlayer1Id:ids[seat[0]],nsPlayer2Id:ids[seat[1]],ewPlayer1Id:ids[seat[2]],ewPlayer2Id:ids[seat[3]],ewSourceTable:0,isByeEw:false})));
    }
  }
  await tx.update(tournamentsTable).set({status:"active",currentRound:1}).where(eq(tournamentsTable.id,t.id));
}
export async function maybeAdvance(tx:Executor,t:Tournament) {
  const round=t.currentRound ?? 1;
  const boards=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,t.id));
  const current=boards.filter(b=>Math.ceil(b.boardNumber/t.dealsPerRound)===round);
  const results=await tx.select().from(duplicateResultsTable).where(and(eq(duplicateResultsTable.tournamentId,t.id),eq(duplicateResultsTable.roundNumber,round)));
  const ready=current.length===t.dealsPerRound && current.every(b=>Array.from({length:t.tableCount},(_,i)=>i+1).every(table=>results.some(r=>r.boardId===b.id && r.tableNumber===table)));
  if(ready && round<t.roundCount) await tx.update(tournamentsTable).set({currentRound:round+1}).where(eq(tournamentsTable.id,t.id));
}
export async function saveResult(tx:Executor,t:Tournament,userId:string,body:unknown) {
  if(t.status!=="active") return fail(409,"Wyniki można zapisywać wyłącznie podczas aktywnego turnieju");
  const parsed=SaveDuplicateResultBody.safeParse(body);
  if(!parsed.success) return fail(400,"Nieprawidłowy zapis rozdania");
  const data=parsed.data;
  const [board]=await tx.select().from(duplicateBoardsTable).where(and(eq(duplicateBoardsTable.id,data.boardId),eq(duplicateBoardsTable.tournamentId,t.id)));
  if(!board || data.tableNumber>t.tableCount) return fail(400,"Rozdanie lub stół nie należy do tego turnieju");
  const roundNumber=Math.ceil(board.boardNumber/t.dealsPerRound);
  if(roundNumber>(t.currentRound ?? 1)) return fail(409,"Ta runda jeszcze się nie rozpoczęła");
  const organizer=t.organizerId===userId;
  if(!organizer) {
    if(roundNumber!==t.currentRound) return fail(403,"Poprawki poprzednich rund zgłasza się organizatorowi");
    const roster=await getRoster(tx,t.id);
    const mine=roster.filter(p=>p.userId===userId).map(p=>p.playerId);
    const [round]=await tx.select().from(tournamentRoundsTable).where(and(eq(tournamentRoundsTable.tournamentId,t.id),eq(tournamentRoundsTable.roundNumber,roundNumber)));
    const [seat]=round ? await tx.select().from(roundTableAssignmentsTable).where(and(eq(roundTableAssignmentsTable.roundId,round.id),eq(roundTableAssignmentsTable.tableNumber,data.tableNumber))) : [];
    if(!seat || ![seat.nsPlayer1Id,seat.nsPlayer2Id,seat.ewPlayer1Id,seat.ewPlayer2Id].some(p=>p && mine.includes(p))) return fail(403,"Możesz zapisywać tylko wyniki swojego stołu w aktualnej rundzie");
  }
  if(data.status==="interrupted" && !organizer) return fail(403,"Tylko organizator oznacza rozdania jako przerwane");
  let nsScore:number|null=null;
  if(data.status==="played") {
    if(data.level===undefined || !data.suit || !data.declarer || data.tricks===undefined || !data.doubled) return fail(400,"Podaj pełny kontrakt i liczbę zdobytych lew (0–13)");
    nsScore=calculateBridgeScore(data.level,data.suit as Suit,data.doubled as Doubled,data.declarer as Direction,data.tricks-data.level-6,board.vulnerability);
  } else if(data.status==="passed_out") nsScore=0;
  const [previous]=await tx.select().from(duplicateResultsTable).where(and(eq(duplicateResultsTable.tournamentId,t.id),eq(duplicateResultsTable.boardId,board.id),eq(duplicateResultsTable.tableNumber,data.tableNumber)));
  const reason=data.reason?.trim();
  if((previous || data.status==="interrupted") && (!reason || reason.length<3)) return fail(400,"Podaj powód korekty lub przerwania (min. 3 znaki)");
  const values={tournamentId:t.id,boardId:board.id,tableNumber:data.tableNumber,roundNumber,status:data.status,
    level:data.status==="played"?data.level!:null,suit:data.status==="played"?data.suit!:null,doubled:data.status==="played"?data.doubled!:null,
    declarer:data.status==="played"?data.declarer!:null,tricks:data.status==="played"?data.tricks!:null,nsScore};
  const [saved]=previous ? await tx.update(duplicateResultsTable).set(values).where(eq(duplicateResultsTable.id,previous.id)).returning()
    : await tx.insert(duplicateResultsTable).values(values).returning();
  await auditChange(tx,t,userId,saved.id,board.boardNumber,roundNumber,data.tableNumber,reason ?? "Pierwszy zapis",previous ?? {},saved);
  await maybeAdvance(tx,t);
}
export async function deleteResult(tx:Executor,t:Tournament,userId:string,resultId:string,reason:string) {
  requireOrganizer(t,userId);
  reason=reason.trim();
  if(reason.length<3 || reason.length>280) return fail(400,"Podaj powód usunięcia (3–280 znaków)");
  if(t.status!=="active") return fail(409,"Wyniki zakończonego turnieju są zamrożone");
  const [old]=await tx.select().from(duplicateResultsTable).where(and(eq(duplicateResultsTable.id,resultId),eq(duplicateResultsTable.tournamentId,t.id)));
  if(!old) return fail(404,"Wynik nie istnieje");
  const [board]=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.id,old.boardId));
  await auditChange(tx,t,userId,old.id,board.boardNumber,old.roundNumber,old.tableNumber,reason,old,{deleted:true,boardId:old.boardId,tableNumber:old.tableNumber});
  await tx.delete(duplicateResultsTable).where(eq(duplicateResultsTable.id,old.id));
}
