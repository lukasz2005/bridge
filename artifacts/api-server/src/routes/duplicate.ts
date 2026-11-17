import { Router, type IRouter, type RequestHandler } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import { db, tournamentsTable, tournamentPlayersTable, playersTable, duplicateBoardsTable, duplicateResultsTable, tournamentRoundsTable, roundTableAssignmentsTable, boardResultChangesTable } from "@workspace/db";
import { DeleteDuplicateResultBody } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { duplicateState, tournamentAccess, TournamentError, fail, getRoster, auditChange } from "../services/duplicate-state.js";
import type { Executor } from "../services/duplicate-state.js";
import { prepareBoards, editBoard, startDuplicate, saveResult, deleteResult, requireOrganizer, requireDraft } from "../services/duplicate-actions.js";

const router: IRouter=Router();
type Tournament=typeof tournamentsTable.$inferSelect;
const idOf=(value:unknown)=>String(value);
const wrap=(handler:RequestHandler):RequestHandler=>async(req,res,next)=>{
  try { await handler(req,res,next); }
  catch(error) {
    if(error instanceof TournamentError) res.status(error.status).json({error:error.message});
    else if(error instanceof z.ZodError) res.status(400).json({error:"Nieprawidłowe dane wejściowe"});
    else next(error);
  }
};
const operate=(action:(tx:Executor,t:Tournament,userId:string,req:Parameters<RequestHandler>[0])=>Promise<void>):RequestHandler=>wrap(async(req,res)=>{
  const id=idOf(req.params.id),userId=req.user!.id;
  const state=await db.transaction(async tx=>{
    // One row lock serializes writes, start/finish, roster changes and round transitions.
    const t=await tournamentAccess(tx,id,userId,true);
    if(t.scoringMode!=="cross_imp") return fail(409,"Ten turniej używa historycznych zasad");
    await action(tx,t,userId,req);
    return duplicateState(tx,id,userId);
  });
  res.json(state);
});

router.get("/join/:code",requireAuth,wrap(async(req,res,next)=>{
  const [t]=await db.select().from(tournamentsTable).where(eq(tournamentsTable.joinCode,idOf(req.params.code).toUpperCase()));
  if(!t || t.scoringMode!=="cross_imp") { next(); return; }
  const roster=await db.select().from(tournamentPlayersTable).innerJoin(playersTable,eq(playersTable.id,tournamentPlayersTable.playerId)).where(eq(tournamentPlayersTable.tournamentId,t.id));
  const mine=roster.find(p=>p.players.userId===req.user!.id);
  const {organizerId:_,...publicTournament}=t;
  res.json({...publicTournament,myPlayerId:mine?.players.id ?? null,myTableNumber:null,mySide:null,
    players:roster.map(p=>({...p.tournament_players,player:{id:p.players.id,fullName:p.players.fullName,nickname:p.players.nickname,createdAt:p.players.createdAt}}))});
}));

router.post("/join/:code/self",requireAuth,wrap(async(req,res,next)=>{
  const [found]=await db.select().from(tournamentsTable).where(eq(tournamentsTable.joinCode,idOf(req.params.code).toUpperCase()));
  if(!found || found.scoringMode!=="cross_imp") { next(); return; }
  await db.transaction(async tx=>{
    const [t]=await tx.select().from(tournamentsTable).where(eq(tournamentsTable.id,found.id)).for("update");
    const roster=await getRoster(tx,t.id);
    if(roster.some(p=>p.userId===req.user!.id)) return;
    requireDraft(t);
    const invitation=roster.find(p=>!p.userId && p.email?.toLowerCase()===req.user!.email.toLowerCase());
    if(invitation) {
      await tx.update(playersTable).set({userId:req.user!.id}).where(eq(playersTable.id,invitation.playerId));
      return;
    }
    if(roster.length>=t.tableCount*4) return fail(409,`Turniej ma już komplet ${t.tableCount*4} graczy`);
    let [player]=await tx.select().from(playersTable).where(eq(playersTable.userId,req.user!.id));
    if(!player) [player]=await tx.insert(playersTable).values({fullName:req.user!.fullName || req.user!.username,createdBy:req.user!.id,userId:req.user!.id}).returning();
    await tx.insert(tournamentPlayersTable).values({tournamentId:t.id,playerId:player.id});
  });
  res.json({success:true});
}));

// Guard old routes too: they must never expose another user's tournament or
// mutate a live roster. New Cross-IMP data must not fall through legacy scoring.
router.use("/tournaments/:id",requireAuth,wrap(async(req,res,next)=>{
  const t=await tournamentAccess(db,idOf(req.params.id),req.user!.id);
  if(req.method!=="GET" && !req.path.startsWith("/results") && !req.path.startsWith("/duplicate/results"))
    requireOrganizer(t,req.user!.id);
  if(t.scoringMode==="cross_imp" && /^\/(results|round|rounds|standings|analytics|export)(\/|$)/.test(req.path))
    return fail(409,"Ten turniej korzysta z nowego widoku turnieju porównawczego");
  if(/^\/players(\/|$)/.test(req.path) && req.method!=="GET") {
    requireOrganizer(t,req.user!.id);
    if(t.status!=="draft") return fail(409,"Skład jest zablokowany po rozpoczęciu turnieju");
  }
  res.locals.tournament=t;
  next();
}));

router.get("/tournaments/:id/duplicate",wrap(async(req,res)=>{
  const state=await db.transaction(tx=>duplicateState(tx,idOf(req.params.id),req.user!.id),{isolationLevel:"repeatable read",accessMode:"read only"});
  res.json(state);
}));
router.post("/tournaments/:id/duplicate/boards",operate((tx,t,user)=>prepareBoards(tx,t,user)));
router.put("/tournaments/:id/duplicate/boards/:boardId",operate((tx,t,user,req)=>editBoard(tx,t,user,idOf(req.params.boardId),req.body)));
router.post("/tournaments/:id/duplicate/results",operate((tx,t,user,req)=>saveResult(tx,t,user,req.body)));
router.delete("/tournaments/:id/duplicate/results/:resultId",operate((tx,t,user,req)=>{
  const data=DeleteDuplicateResultBody.parse(req.body);
  return deleteResult(tx,t,user,idOf(req.params.resultId),data.reason.trim());
}));

router.patch("/tournaments/:id/status",wrap(async(req,res,next)=>{
  if((res.locals.tournament as Tournament).scoringMode!=="cross_imp") { next(); return; }
  const action=z.enum(["start","finish"]).parse(req.body?.action);
  const state=await db.transaction(async tx=>{
    const t=await tournamentAccess(tx,idOf(req.params.id),req.user!.id,true);
    requireOrganizer(t,req.user!.id);
    if(action==="start") await startDuplicate(tx,t,req.user!.id);
    else {
      if(t.status!=="active") return fail(409,"Zakończyć można tylko aktywny turniej");
      const boards=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,t.id));
      const results=await tx.select().from(duplicateResultsTable).where(eq(duplicateResultsTable.tournamentId,t.id));
      // Explicit finish closes unplayed boards without inventing scores.
      for(const b of boards) for(let table=1;table<=t.tableCount;table++) {
        if(results.some(r=>r.boardId===b.id && r.tableNumber===table)) continue;
        const roundNumber=Math.ceil(b.boardNumber/t.dealsPerRound);
        const [saved]=await tx.insert(duplicateResultsTable).values({tournamentId:t.id,boardId:b.id,tableNumber:table,roundNumber,status:"interrupted"}).returning();
        await auditChange(tx,t,req.user!.id,saved.id,b.boardNumber,roundNumber,table,"Zakończenie turnieju — nierozgrane",{},saved);
      }
      await tx.update(tournamentsTable).set({status:"finished"}).where(eq(tournamentsTable.id,t.id));
    }
    return duplicateState(tx,t.id,req.user!.id);
  });
  // Existing status hook expects Tournament; retain that public contract.
  const [updated]=await db.select().from(tournamentsTable).where(eq(tournamentsTable.id,state.tournamentId));
  res.json(updated);
}));

router.post("/tournaments/:id/players",wrap(async(req,res,next)=>{
  if((res.locals.tournament as Tournament).scoringMode!=="cross_imp") { next(); return; }
  const {playerId}=z.object({playerId:z.string().min(1)}).parse(req.body);
  const added=await db.transaction(async tx=>{
    const t=await tournamentAccess(tx,idOf(req.params.id),req.user!.id,true);
    requireOrganizer(t,req.user!.id); requireDraft(t);
    const roster=await getRoster(tx,t.id);
    if(roster.length>=t.tableCount*4) return fail(409,`Turniej ma już komplet ${t.tableCount*4} graczy`);
    if(roster.some(p=>p.playerId===playerId)) return fail(409,"Gracz jest już w turnieju");
    const [player]=await tx.select().from(playersTable).where(and(eq(playersTable.id,playerId),eq(playersTable.createdBy,req.user!.id)));
    if(!player) return fail(403,"Możesz dodawać tylko profile ze swojej listy graczy");
    const [row]=await tx.insert(tournamentPlayersTable).values({tournamentId:t.id,playerId}).returning();
    return row;
  });
  res.status(201).json(added);
}));
router.delete("/tournaments/:id/players/:playerId",wrap(async(req,res,next)=>{
  if((res.locals.tournament as Tournament).scoringMode!=="cross_imp") { next(); return; }
  await db.transaction(async tx=>{
    const t=await tournamentAccess(tx,idOf(req.params.id),req.user!.id,true);
    requireOrganizer(t,req.user!.id); requireDraft(t);
    await tx.delete(tournamentPlayersTable).where(and(eq(tournamentPlayersTable.tournamentId,t.id),eq(tournamentPlayersTable.playerId,idOf(req.params.playerId))));
  });
  res.json({success:true});
}));
router.put("/tournaments/:id/players/:playerId",wrap(async(req,res,next)=>{
  if((res.locals.tournament as Tournament).scoringMode!=="cross_imp") { next(); return; }
  const parsed=z.object({
    tableNumber:z.number().int().min(1).nullable(),
    side:z.enum(["NS","EW"]).nullable(),
  }).safeParse(req.body);
  if(!parsed.success || (parsed.data.tableNumber===null)!==(parsed.data.side===null))
    return fail(400,"Wybierz jednocześnie numer stołu i stronę pary albo usuń oba przypisania");
  const playerId=idOf(req.params.playerId);
  const updated=await db.transaction(async tx=>{
    const t=await tournamentAccess(tx,idOf(req.params.id),req.user!.id,true);
    requireOrganizer(t,req.user!.id); requireDraft(t);
    if(t.format!=="pairs") return fail(409,"Stałe pary można ustawiać tylko w turnieju par");
    if(parsed.data.tableNumber!==null && parsed.data.tableNumber>t.tableCount)
      return fail(400,"Numer stołu przekracza liczbę stołów w turnieju");
    const roster=await getRoster(tx,t.id);
    if(!roster.some(p=>p.playerId===playerId)) return fail(404,"Gracz nie należy do tego turnieju");
    if(parsed.data.tableNumber!==null && parsed.data.side!==null) {
      const count=roster.filter(p=>p.playerId!==playerId && p.tableNumber===parsed.data.tableNumber && p.side===parsed.data.side).length;
      if(count>=2) return fail(409,"Ta para ma już dwóch graczy");
    }
    const [row]=await tx.update(tournamentPlayersTable).set(parsed.data)
      .where(and(eq(tournamentPlayersTable.tournamentId,t.id),eq(tournamentPlayersTable.playerId,playerId))).returning();
    return row;
  });
  res.json(updated);
}));
router.delete("/tournaments/:id",wrap(async(req,res,next)=>{
  if((res.locals.tournament as Tournament).scoringMode!=="cross_imp") { next(); return; }
  await db.transaction(async tx=>{
    const t=await tournamentAccess(tx,idOf(req.params.id),req.user!.id,true); requireOrganizer(t,req.user!.id);
    const rounds=await tx.select().from(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId,t.id));
    if(rounds.length) await tx.delete(roundTableAssignmentsTable).where(inArray(roundTableAssignmentsTable.roundId,rounds.map(r=>r.id)));
    await tx.delete(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId,t.id));
    await tx.delete(duplicateResultsTable).where(eq(duplicateResultsTable.tournamentId,t.id));
    await tx.delete(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,t.id));
    await tx.delete(boardResultChangesTable).where(eq(boardResultChangesTable.tournamentId,t.id));
    await tx.delete(tournamentPlayersTable).where(eq(tournamentPlayersTable.tournamentId,t.id));
    await tx.delete(tournamentsTable).where(eq(tournamentsTable.id,t.id));
  });
  res.json({success:true});
}));
export default router;
