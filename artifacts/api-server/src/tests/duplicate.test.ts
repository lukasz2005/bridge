import assert from "node:assert/strict";
import { test, after } from "node:test";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool, tournamentsTable, playersTable, tournamentPlayersTable, duplicateBoardsTable, duplicateResultsTable, tournamentRoundsTable, roundTableAssignmentsTable, boardResultChangesTable } from "@workspace/db";
import { calculateBridgeScore, differenceToImps, IMP_THRESHOLDS, crossImps, WHIST_8, buildMovement, buildMitchellMovement, validateHands, validateConfiguration, validatePairConfiguration, DECK } from "@workspace/bridge-core";
import { GetDuplicateStateResponse } from "@workspace/api-zod";
import { prepareBoards, startDuplicate, saveResult, deleteResult, editBoard } from "../services/duplicate-actions.js";
import { duplicateState, tournamentAccess, TournamentError } from "../services/duplicate-state.js";

test("Official WBF IMP boundaries in both directions, including zero and 24 IMP",()=>{
  for(let i=1;i<IMP_THRESHOLDS.length;i++) {
    const threshold=IMP_THRESHOLDS[i];
    assert.equal(differenceToImps(threshold),i);
    assert.equal(differenceToImps(threshold-1),i-1);
    assert.equal(differenceToImps(-threshold),-i);
    assert.equal(differenceToImps(-(threshold-1)),i===1 ? 0 : -(i-1));
  }
  assert.equal(differenceToImps(0),0);
  assert.equal(differenceToImps(100000),24);
});

test("Duplicate raw scores: partscores, games, slams, doubles, redoubles, penalties, NS sign",()=>{
  const cases: Parameters<typeof calculateBridgeScore>[]=[
    [4,"S","none","N",0,"none"],[4,"S","none","N",0,"both"],
    [3,"NT","none","N",1,"none"],[2,"H","doubled","N",0,"none"],
    [3,"NT","doubled","N",-3,"none"],[3,"NT","doubled","N",-3,"both"],
    [6,"NT","none","N",0,"none"],[6,"NT","none","N",0,"both"],
    [7,"NT","none","N",0,"none"],[7,"NT","none","N",0,"both"],
    [2,"C","none","N",1,"none"],[2,"H","redoubled","N",0,"none"],
    [3,"NT","redoubled","E",-4,"none"],[1,"NT","none","S",0,"ew"],
    [3,"NT","doubled","E",1,"ew"],[3,"NT","none","W",-2,"ns"],
  ];
  const expected=[420,620,430,470,-500,-800,990,1440,1520,2220,110,640,1600,90,-950,100];
  cases.forEach((input,i)=>assert.equal(calculateBridgeScore(...input),expected[i],JSON.stringify(input)));
  assert.throws(()=>calculateBridgeScore(7,"NT","none","N",1,"none"));
  assert.throws(()=>calculateBridgeScore(1,"C","none","N",-8,"none"));
});

test("Cross-IMP averages converted pairwise differences, not raw-score averages",()=>{
  const result=crossImps([620,170,0].map((score,i)=>({id:String(i),boardId:"A",status:"played",nsScore:score})));
  assert.equal(result.get("0"),11); // mean(10,12), not IMP(620-85)
  assert.equal(result.get("1"),-2.5);
  assert.equal(result.get("2"),-8.5);
  assert.equal([...result.values()].reduce<number>((sum,n)=>sum+n!,0),0);
  assert.equal(crossImps([{id:"one",boardId:"B",status:"played",nsScore:420}]).get("one"),null);
});

test("House-rule four passes: always zero, but a zero reference for other tables; interrupted never a reference",()=>{
  const input=[
    {id:"played",boardId:"A",status:"played",nsScore:420},
    {id:"passed",boardId:"A",status:"passed_out",nsScore:0},
    {id:"stopped",boardId:"A",status:"interrupted",nsScore:null},
    {id:"unrelated",boardId:"B",status:"played",nsScore:620},
  ];
  const points=crossImps(input);
  assert.equal(points.get("played"),9);
  assert.equal(points.get("passed"),0);
  assert.equal(points.get("stopped"),null);
  assert.equal(points.get("unrelated"),null);
  assert.equal(crossImps([input[1]]).get("passed"),0);
  assert.equal(crossImps([input[0],input[2]]).get("played"),null);
  assert.equal(crossImps([{...input[0],nsScore:0},input[1]]).get("played"),0);
});

test("Verified individual Whist movement: unique partners, no double seating, balanced opponents",()=>{
  const partners=new Map<string,number>(), opponents=new Map<string,number>();
  const increment=(map:Map<string,number>,a:number,b:number)=>{ const key=[a,b].sort().join("-"); map.set(key,(map.get(key)??0)+1); };
  for(const round of WHIST_8) {
    assert.deepEqual([...round.flat()].sort(),[0,1,2,3,4,5,6,7]);
    for(const [n,s,e,w] of round) {
      increment(partners,n,s); increment(partners,e,w);
      for(const a of [n,s]) for(const b of [e,w]) increment(opponents,a,b);
    }
  }
  assert.equal(partners.size,28);
  assert.ok([...partners.values()].every(n=>n===1));
  assert.equal(opponents.size,28);
  assert.ok([...opponents.values()].every(n=>n===2));
  assert.equal(validateConfiguration(2,7),null);
  assert.equal(validateConfiguration(3,11),null);
  assert.ok(validateConfiguration(3,12));
  assert.ok(validateConfiguration(2,8));
  assert.ok(validateConfiguration(1,1));
  assert.ok(validateConfiguration(9,1));
});

test("Movement for 3-8 tables: valid seating, unique partners, balanced opponents and directions",()=>{
  for(const tables of [3,4,5,6,8]) {
    const n=tables*4, rounds=n-1;
    const movement=buildMovement(tables,rounds);
    assert.equal(movement.length,rounds);
    const partners=new Map<string,number>(), opponents=new Map<string,number>(), ns=new Array(n).fill(0);
    const inc=(m:Map<string,number>,a:number,b:number)=>{ const k=[a,b].sort((x,y)=>x-y).join("-"); m.set(k,(m.get(k)??0)+1); };
    for(const round of movement) {
      assert.deepEqual([...round.flatMap(t=>t.seats)].sort((a,b)=>a-b),Array.from({length:n},(_,i)=>i));
      assert.deepEqual(round.map(t=>t.tableNumber).sort((a:number,b:number)=>a-b),Array.from({length:tables},(_,i)=>i+1));
      for(const {seats:[a,b,c,d]} of round) { inc(partners,a,b); inc(partners,c,d); ns[a]++; ns[b]++; for(const x of [a,b]) for(const y of [c,d]) inc(opponents,x,y); }
    }
    assert.equal(partners.size,n*(n-1)/2);
    assert.ok([...partners.values()].every(v=>v===1));
    const maxOpp=Math.max(...opponents.values());
    assert.ok(maxOpp<=4,`${tables} tables: opponent repeats ${maxOpp}`);
    assert.ok(Math.max(...ns)-Math.min(...ns)<=3,`${tables} tables: NS imbalance`);
  }
  assert.deepEqual(buildMovement(3,5),buildMovement(3,5));
});

test("Mitchell pair movement keeps NS pairs fixed and rotates every EW pair once",()=>{
  for(const tables of [2,3,4,5,6,7,8]) {
    const movement=buildMitchellMovement(tables,tables);
    assert.equal(movement.length,tables);
    for(const round of movement) {
      assert.deepEqual(round.map(t=>t.tableNumber),Array.from({length:tables},(_,i)=>i+1));
      assert.deepEqual(round.map(t=>t.ewSourceTable).sort((a,b)=>a-b),Array.from({length:tables},(_,i)=>i+1));
    }
    for(const table of movement[0]) {
      const visits=movement.map(round=>round.find(t=>t.tableNumber===table.tableNumber)!.ewSourceTable);
      assert.equal(new Set(visits).size,tables);
    }
  }
  assert.equal(validatePairConfiguration(2,2),null);
  assert.equal(validatePairConfiguration(3,3),null);
  assert.ok(validatePairConfiguration(2,3));
  assert.ok(validatePairConfiguration(1,1));
});

test("Database integration: preparation, movement, full individual attribution, corrections/deletion, permissions and readiness",async()=>{
  const rollback=new Error("TEST_ROLLBACK");
  try {
    await db.transaction(async tx=>{
      const organizer=randomUUID();
      const [t]=await tx.insert(tournamentsTable).values({name:"Test rollback IMP",organizerId:organizer,joinCode:randomUUID(),format:"individual",movementType:"individual_whist",scoringMode:"cross_imp",vulnerabilityMode:"standard",tableCount:2,roundCount:2,dealsPerRound:2}).returning();
      const users=Array.from({length:8},()=>randomUUID());
      const players=await tx.insert(playersTable).values(users.map((u,i)=>({fullName:`Test ${i}`,userId:u,createdBy:organizer}))).returning();
      await tx.insert(tournamentPlayersTable).values(players.map(p=>({tournamentId:t.id,playerId:p.id})));
      await prepareBoards(tx,t,organizer);
      const before=await duplicateState(tx,t.id,organizer);
      assert.equal(before.boards.length,4);
      assert.deepEqual(before.boards.map(board=>board.dealer),["N","E","S","W"]);
      assert.deepEqual(before.boards.map(board=>board.vulnerability),["none","ns","ew","both"]);
      for(const board of before.boards) assert.ok(validateHands(board.hands!));
      await prepareBoards(tx,t,organizer);
      assert.deepEqual((await duplicateState(tx,t.id,organizer)).boards,before.boards);
      assert.ok((await duplicateState(tx,t.id,users[0])).boards.every(b=>!("hands" in b)));
      const [noVulnerabilityTournament]=await tx.insert(tournamentsTable).values({name:"Test bez podatności",organizerId:organizer,joinCode:randomUUID(),format:"individual",movementType:"individual_whist",scoringMode:"cross_imp",vulnerabilityMode:"all_none",tableCount:2,roundCount:1,dealsPerRound:4}).returning();
      await prepareBoards(tx,noVulnerabilityTournament,organizer);
      const noVulnerabilityBoards=await tx.select().from(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,noVulnerabilityTournament.id));
      assert.ok(noVulnerabilityBoards.every(board=>board.vulnerability==="none"));
      const badHands={N:DECK.slice(0,13),S:DECK.slice(0,13),E:DECK.slice(26,39),W:DECK.slice(39)};
      await assert.rejects(editBoard(tx,t,organizer,before.boards[0].id,{dealer:"N",vulnerability:"none",hands:badHands}),TournamentError);
      await tx.update(duplicateBoardsTable).set({vulnerability:"none"}).where(eq(duplicateBoardsTable.tournamentId,t.id));
      await startDuplicate(tx,t,organizer);
      const current=async()=>{ const [row]=await tx.select().from(tournamentsTable).where(eq(tournamentsTable.id,t.id)); return row; };
      let state=await duplicateState(tx,t.id,organizer);
      assert.ok(GetDuplicateStateResponse.safeParse(state).success,"Response matches generated OpenAPI");
      assert.equal(state.seats.length,4);
      assert.ok(state.boards.every(b=>!("hands" in b)));
      await assert.rejects(prepareBoards(tx,await current(),organizer),TournamentError);
      const [b1,b2,b3]=state.boards;
      const contract={status:"played",level:4,suit:"S",doubled:"none",declarer:"N",tricks:10};
      await assert.rejects(saveResult(tx,await current(),organizer,{boardId:b3.id,tableNumber:1,...contract}),TournamentError);
      await saveResult(tx,await current(),organizer,{boardId:b1.id,tableNumber:1,...contract});
      state=await duplicateState(tx,t.id,organizer);
      assert.equal(state.results[0].nsImps,null);
      await saveResult(tx,await current(),organizer,{boardId:b1.id,tableNumber:2,status:"passed_out"});
      state=await duplicateState(tx,t.id,organizer);
      assert.equal(state.results.find(r=>r.tableNumber===1)!.nsImps,9);
      assert.equal(state.results.find(r=>r.tableNumber===2)!.nsImps,0);
      await saveResult(tx,await current(),organizer,{boardId:b2.id,tableNumber:1,status:"interrupted",reason:"Koniec czasu"});
      assert.equal((await current()).currentRound,1,"one ready table cannot move the whole tournament");
      state=await duplicateState(tx,t.id,organizer);
      assert.ok(state.seats.find(s=>s.roundNumber===1 && s.tableNumber===1)!.ready);
      await saveResult(tx,await current(),organizer,{boardId:b2.id,tableNumber:2,...contract});
      state=await duplicateState(tx,t.id,organizer);
      assert.equal(state.currentRound,2);
      const firstNS=state.seats.find(s=>s.roundNumber===1 && s.tableNumber===1)!.N;
      const firstEW=state.seats.find(s=>s.roundNumber===1 && s.tableNumber===1)!.E;
      const entry=state.standings.find(p=>p.playerId===firstNS)!;
      assert.equal(entry.totalImps,9,"full IMP assigned to each partner, never halved");
      assert.equal(state.standings.find(p=>p.playerId===firstEW)!.totalImps,-9);
      assert.equal(entry.played,1); assert.equal(entry.evaluated,1); assert.equal(entry.averageImps,9);
      assert.equal(entry.declared,1);
      const dummy=state.seats.find(s=>s.roundNumber===1 && s.tableNumber===1)!.S;
      assert.equal(state.standings.find(p=>p.playerId===dummy)!.declared,0,"dummy is not the declarer");
      const passNS=state.seats.find(s=>s.roundNumber===1 && s.tableNumber===2)!.N;
      const passEntry=state.standings.find(p=>p.playerId===passNS)!;
      assert.equal(passEntry.played,2); assert.equal(passEntry.evaluated,1); assert.equal(passEntry.averageImps,0);
      await assert.rejects(saveResult(tx,await current(),organizer,{boardId:b1.id,tableNumber:2,...contract}),TournamentError,"corrections need a reason");
      await saveResult(tx,await current(),organizer,{boardId:b1.id,tableNumber:2,...contract,level:1,suit:"NT",tricks:7,reason:"Poprawny kontrakt"});
      state=await duplicateState(tx,t.id,organizer);
      assert.equal(state.results.find(r=>r.boardId===b1.id && r.tableNumber===1)!.nsImps,8);
      const corrected=state.results.find(r=>r.boardId===b1.id && r.tableNumber===2)!;
      await assert.rejects(deleteResult(tx,await current(),organizer,corrected.id,"   "),TournamentError);
      await deleteResult(tx,await current(),organizer,corrected.id,"Błędny wpis");
      state=await duplicateState(tx,t.id,organizer);
      assert.equal(state.results.find(r=>r.boardId===b1.id)!.nsImps,null);
      assert.ok(state.audit.some(h=>(h.newData as {deleted?:boolean}).deleted));
      const seat=state.seats.find(s=>s.roundNumber===2 && s.tableNumber===1)!;
      const user=players.find(p=>p.id===seat.N)!.userId!;
      await assert.rejects(saveResult(tx,await current(),user,{boardId:b3.id,tableNumber:2,...contract}),TournamentError,"actual round seats govern access");
      await saveResult(tx,await current(),user,{boardId:b3.id,tableNumber:1,...contract});
      const participant=await duplicateState(tx,t.id,user);
      assert.equal(participant.standingsVisible,false);
      assert.equal(participant.standings.length,0);
      assert.ok(participant.boards.every(b=>!("hands" in b)));
      assert.ok(participant.results.filter(r=>r.status!=="passed_out").every(r=>r.nsImps===null));
      await assert.rejects(saveResult(tx,await current(),user,{boardId:b1.id,tableNumber:1,...contract,reason:"Korekta wstecz"}),TournamentError);
      await assert.rejects(duplicateState(tx,t.id,randomUUID()),TournamentError);
      await tx.update(tournamentsTable).set({status:"finished"}).where(eq(tournamentsTable.id,t.id));
      assert.ok((await duplicateState(tx,t.id,user)).boards.every(b=>"hands" in b));
      await assert.rejects(saveResult(tx,await current(),organizer,{boardId:b3.id,tableNumber:1,...contract}),TournamentError);
      throw rollback;
    });
  } catch(error) { if(error!==rollback) throw error; }
});
test("Pair Cross-IMP start preserves chosen pairs and rotates EW pairs by Mitchell",async()=>{
  const rollback=new Error("TEST_ROLLBACK");
  try {
    await db.transaction(async tx=>{
      const organizer=randomUUID();
      const [t]=await tx.insert(tournamentsTable).values({name:"Test fixed pairs",organizerId:organizer,joinCode:randomUUID(),format:"pairs",movementType:"mitchell",scoringMode:"cross_imp",vulnerabilityMode:"random",tableCount:2,roundCount:2,dealsPerRound:1}).returning();
      const players=await tx.insert(playersTable).values(Array.from({length:8},(_,i)=>({fullName:`Pair ${i}`,userId:randomUUID(),createdBy:organizer}))).returning();
      await tx.insert(tournamentPlayersTable).values(players.map((p,i)=>({
        tournamentId:t.id,playerId:p.id,tableNumber:Math.floor(i/4)+1,side:(i%4<2?"NS":"EW") as "NS"|"EW",
      })));
      await prepareBoards(tx,t,organizer);
      await startDuplicate(tx,t,organizer);
      const state=await duplicateState(tx,t.id,organizer);
      const get=(round:number,table:number)=>state.seats.find(s=>s.roundNumber===round && s.tableNumber===table)!;
      assert.deepEqual([get(1,1).N,get(1,1).S],[players[0].id,players[1].id]);
      assert.deepEqual([get(1,1).E,get(1,1).W],[players[2].id,players[3].id]);
      assert.deepEqual([get(2,1).N,get(2,1).S],[players[0].id,players[1].id]);
      assert.deepEqual([get(2,1).E,get(2,1).W],[players[6].id,players[7].id]);
      assert.deepEqual([get(2,2).E,get(2,2).W],[players[2].id,players[3].id]);
      throw rollback;
    });
  } catch(e) {
    assert.equal(e,rollback);
  }
});

test("Concurrent writers: exactly one round transition; duplicate submissions cannot silently overwrite",async()=>{
  const tournamentId=randomUUID(),organizer=randomUUID();
  try {
    await db.transaction(async tx=>{
      const [t]=await tx.insert(tournamentsTable).values({id:tournamentId,name:"Concurrency fixture",organizerId:organizer,joinCode:randomUUID(),format:"individual",movementType:"individual_whist",scoringMode:"cross_imp",vulnerabilityMode:"random",tableCount:2,roundCount:3,dealsPerRound:1}).returning();
      const players=await tx.insert(playersTable).values(Array.from({length:8},(_,i)=>({fullName:`Concurrency ${i}`,createdBy:organizer}))).returning();
      await tx.insert(tournamentPlayersTable).values(players.map(p=>({tournamentId,playerId:p.id})));
      await prepareBoards(tx,t,organizer);
      await startDuplicate(tx,t,organizer);
    });
    let state=await db.transaction(tx=>duplicateState(tx,tournamentId,organizer));
    const save=(boardId:string,tableNumber:number)=>db.transaction(async tx=>{
      const t=await tournamentAccess(tx,tournamentId,organizer,true);
      await saveResult(tx,t,organizer,{boardId,tableNumber,status:"passed_out"});
    });
    await Promise.all([save(state.boards[0].id,1),save(state.boards[0].id,2)]);
    state=await db.transaction(tx=>duplicateState(tx,tournamentId,organizer));
    assert.equal(state.currentRound,2);
    assert.equal(state.results.length,2);
    const race=await Promise.allSettled([save(state.boards[1].id,1),save(state.boards[1].id,1)]);
    assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(race.filter(r=>r.status==="rejected").length,1);
    state=await db.transaction(tx=>duplicateState(tx,tournamentId,organizer));
    assert.equal(state.currentRound,2,"one table alone must not advance");
    assert.equal(state.results.filter(r=>r.boardId===state.boards[1].id && r.tableNumber===1).length,1);
  } finally {
    // Only this test's UUID-scoped fixtures; never touch user tournaments.
    await db.transaction(async tx=>{
      const rounds=await tx.select().from(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId,tournamentId));
      if(rounds.length) await tx.delete(roundTableAssignmentsTable).where(inArray(roundTableAssignmentsTable.roundId,rounds.map(r=>r.id)));
      await tx.delete(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId,tournamentId));
      await tx.delete(boardResultChangesTable).where(eq(boardResultChangesTable.tournamentId,tournamentId));
      await tx.delete(duplicateResultsTable).where(eq(duplicateResultsTable.tournamentId,tournamentId));
      await tx.delete(duplicateBoardsTable).where(eq(duplicateBoardsTable.tournamentId,tournamentId));
      await tx.delete(tournamentPlayersTable).where(eq(tournamentPlayersTable.tournamentId,tournamentId));
      await tx.delete(tournamentsTable).where(eq(tournamentsTable.id,tournamentId));
      await tx.delete(playersTable).where(eq(playersTable.createdBy,organizer));
    });
  }
});
after(async()=>{ await pool.end(); });
