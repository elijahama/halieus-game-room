import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import {isolatedTaskHistory,isolatedTaskEstimate,ISOLATED_TASK_LABELS,validateIsolatedTaskTelemetry,acceptIsolatedTaskTelemetry,isolatedTaskPercent} from "../shared/platform/control-task-telemetry.ts";
const op="fixture-123",at="2026-11-26T09:00:00.000Z";
const snap={schema:1,operationId:op,sequence:2,observedAt:at,tasks:ISOLATED_TASK_LABELS.map((label,i)=>({id:i+1,label,state:i===0?"passed":"queued",startedAt:i===0?at:null,finishedAt:i===0?at:null}))};
const check=s=>validateIsolatedTaskTelemetry(s,op);
const valid=check(snap);assert.ok(valid);assert.equal(isolatedTaskPercent(valid,"running"),9);
assert.equal(validateIsolatedTaskTelemetry(snap,"another-123"),null);
for(const bad of [{...snap,sequence:1},{...snap,tasks:snap.tasks.slice(0,-1)},{...snap,tasks:snap.tasks.map((t,i)=>i===1?{...t,label:"private path"}:t)},{...snap,tasks:snap.tasks.map((t,i)=>i===3?{...t,state:"running",startedAt:at}:t)}])assert.equal(check(bad),null);
const next=check({...snap,sequence:3,tasks:snap.tasks.map((t,i)=>i===1?{...t,state:"running",startedAt:at}:t)});assert.ok(next);assert.equal(acceptIsolatedTaskTelemetry(valid,next),true);assert.equal(acceptIsolatedTaskTelemetry(next,valid),false);assert.equal(isolatedTaskPercent(next,"running"),9);assert.equal(isolatedTaskPercent(next,"succeeded"),9,"Incomplete receipt cannot claim success");
assert.equal(acceptIsolatedTaskTelemetry(valid,valid),true);assert.equal(acceptIsolatedTaskTelemetry(valid,{...valid,observedAt:"2026-11-26T09:01:00.000Z"}),false);
const done=check({...snap,sequence:22,tasks:snap.tasks.map(t=>({...t,state:"passed",startedAt:at,finishedAt:at}))});assert.ok(done);assert.equal(isolatedTaskPercent(done,"running"),99);assert.equal(isolatedTaskPercent(done,"succeeded"),100);
assert.equal(check({...snap,tasks:snap.tasks.map((t,i)=>i===1?{...t,state:["queued"]}:t)}),null);
const deviceId="fixture-device";
const prior=(localOperationId,firstMs=8000)=>{
  let ms=Date.parse(at)-120000;
  const tasks=done.tasks.map((task,i)=>{
    const startedAt=new Date(ms).toISOString();
    ms+=i===0?firstMs:1000;
    return {...task,startedAt,finishedAt:new Date(ms).toISOString()};
  });
  return {deviceId,localOperationId,action:"update",state:"succeeded",
    taskTelemetry:{...done,operationId:localOperationId,observedAt:new Date(ms).toISOString(),tasks}};
};
const a=prior("success-a"),b=prior("success-b"),c=prior("success-c",30000);
const invalid=prior("invalid-1");
invalid.taskTelemetry.tasks[1].startedAt=invalid.taskTelemetry.tasks[0].startedAt;
const excluded=[a,b,a,{...c,state:"failed"},{...c,action:"restart"},{...c,deviceId:"other"},invalid,
  {...c,taskTelemetry:{...c.taskTelemetry,schema:2}},prior(op),prior("zero-time",0)];
assert.deepEqual(isolatedTaskHistory(excluded,deviceId,op),[],"No mixed-device, duplicate, failed or invalid timing samples");
const samples=isolatedTaskHistory([a,b,c],deviceId,op);
assert.equal(samples.length,11);
assert.deepEqual(samples[0],[8000,8000,30000]);
const estimate=isolatedTaskEstimate(next,"running",samples);
assert.equal(estimate.weightBasis,"historical");
assert.equal(estimate.percent,44,"Use the median of comparable runs and count completed work only");
assert.equal(estimate.eta.remainingMs,10000);
assert.equal(isolatedTaskEstimate(done,"running",samples).percent,99);
assert.equal(isolatedTaskEstimate(done,"succeeded",samples).percent,100);

// Execute the actual relay with an isolated store and simulated authenticated
// bridge. Do not send notifications or touch an owner device.
const source=await readFile(new URL("../server/src/platform/control-cloud-server-preload.ts",import.meta.url),"utf8");
const projection=source.slice(source.indexOf("function publicOperation("),source.indexOf("function latestLiveRequest("));
const report=source.slice(source.indexOf("async function handleProgress("),source.indexOf("async function handleStatus("));
const operation={requestId:"request-a",action:"update",deviceId,state:"running",progress:0};
const store={requests:[operation,a,b,c],devices:[]};
const api=vm.createContext({
  validateIsolatedTaskTelemetry,acceptIsolatedTaskTelemetry,isolatedTaskPercent,isolatedTaskHistory,isolatedTaskEstimate,
  readJsonBody:async body=>body,authenticatedAgent:async()=>({device:{deviceId}}),
  boundedText:value=>value,mutateStore:async fn=>fn(store),sendJson:(res,code)=>{res.code=code;},
});
vm.runInContext(ts.transpile(projection+report,{target:ts.ScriptTarget.ES2022}),api);
const issue=async(taskTelemetry,state="running")=>{
  const res={};
  await api.handleProgress({requestId:operation.requestId,localOperationId:op,state,progress:99,
    taskTelemetry,taskSamples:[],taskTiming:{remainingMs:1}},res);
  return res.code;
};
assert.equal(await issue(valid),200);
assert.equal(operation.progress,44);
store.requests=[operation];
assert.equal(await issue(next),200);
const view=api.publicOperation(operation);
assert.equal(view.progress,44,"Frozen medians survive loss of old history and ignore agent weights");
assert.equal(view.taskTiming.basis,"historical");
assert.equal(view.taskTiming.remainingMs,10000);
assert.equal(view.taskSamples,undefined);
assert.equal(await issue(next,"succeeded"),409);
assert.equal(await issue(done,"succeeded"),200);
assert.equal(operation.progress,100);
console.log("PASS exact isolated task receipt schema, bounded labels, ordering, monotonic sequence, estimator and final receipt");
