import assert from "node:assert/strict";
import { JAIL_POSITION } from "../shared/games/mega-board/board.ts";
import { buildBoardOccupancy, remainingJailAttempts } from "../client/src/games/mega-board/boardOccupancy.ts";

const seat=(id,position,extra={})=>({id,position,inJail:false,jailTurns:0,isBankrupt:false,...extra});
const players=[
  seat("jailed-a",JAIL_POSITION,{inJail:true,jailTurns:0}),
  seat("jailed-b",JAIL_POSITION,{inJail:true,jailTurns:2,isConnected:false}),
  seat("visitor",JAIL_POSITION,{isAi:true}),
  seat("release",JAIL_POSITION),
  seat("a",5),seat("b",5,{autopilotEnabled:true}),
  seat("bankrupt",5,{isBankrupt:true}),
  seat("moving",8),
];
const group=(result,zone,position)=>result.groups.find(g=>g.zone===zone&&g.position===position);
const narrow=buildBoardOccupancy(players,{moving:5},"moving","release",350);
assert.deepEqual(group(narrow,"jail",JAIL_POSITION).players.map(p=>p.id),["jailed-a","jailed-b"]);
assert.equal(group(narrow,"jail",JAIL_POSITION).collapsed,true);
assert.deepEqual(group(narrow,"visiting",JAIL_POSITION).players.map(p=>p.id),["visitor"]);
assert.deepEqual(group(narrow,"release-pending",JAIL_POSITION).players.map(p=>p.id),["release"]);
assert.deepEqual(group(narrow,"space",5).players.map(p=>p.id),["a","b"]);
assert.equal(group(narrow,"space",5).collapsed,true);
assert.deepEqual(narrow.moving.map(p=>p.player.id),["moving"]);
assert.equal(remainingJailAttempts(players[0]),3);
assert.equal(remainingJailAttempts(players[1]),1);
assert.equal(remainingJailAttempts(players[2]),null);
const wide=buildBoardOccupancy(players,{},null,"release",850);
assert.equal(group(wide,"space",5).collapsed,false);
assert.equal(group(wide,"jail",JAIL_POSITION).collapsed,false);
assert.equal(group(wide,"space",8).players.length,1);
const dense=buildBoardOccupancy(Array.from({length:8},(_,i)=>seat("p"+i,5)),{},null,null,850);
assert.equal(group(dense,"space",5).players.length,8);
assert.equal(group(dense,"space",5).collapsed,true);
const arriving=buildBoardOccupancy([seat("arriving",JAIL_POSITION,{inJail:true})],{arriving:3},null,null,350);
assert.equal(arriving.groups.length,0);
assert.equal(arriving.moving[0].position,3);
const single=buildBoardOccupancy([seat("only",JAIL_POSITION,{inJail:true,jailTurns:1})],{},null,null,350);
assert.equal(group(single,"jail",JAIL_POSITION).collapsed,true,"Compact jail counter exposes inspection even for one prisoner");
assert.equal(remainingJailAttempts(group(single,"jail",JAIL_POSITION).players[0]),2);
const singleWide=buildBoardOccupancy([seat("only",JAIL_POSITION,{inJail:true,jailTurns:2})],{},null,null,850);
assert.equal(group(singleWide,"jail",JAIL_POSITION).collapsed,true,"A lone prisoner remains inspectable on larger screens");
const released=buildBoardOccupancy([seat("released",JAIL_POSITION)],{},null,null,350);
assert.equal(group(released,"jail",JAIL_POSITION),undefined);
assert.equal(group(released,"visiting",JAIL_POSITION).players.length,1);
console.log("PASS ABOS occupancy groups, responsive thresholds, jail, release pending, movement and bankrupt filtering");
