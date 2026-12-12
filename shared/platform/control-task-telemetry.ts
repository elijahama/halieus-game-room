import { estimateControlUpdate, type UpdateTaskState } from "./control-update-progress.js";

export const ISOLATED_TASK_LABELS = [
 "Fetch canonical main", "Verify published fingerprint", "Install dependencies",
 "Security audit", "Client/server typecheck", "Production build", "Platform regressions",
 "Oracle package preflight", "Final fingerprint", "Oracle deployment and verification", "Final receipt",
] as const;
export interface IsolatedTaskTelemetry {
 schema: 1; operationId: string; sequence: number; observedAt: string;
 tasks: { id:number; label:string; state:UpdateTaskState; startedAt:string|null; finishedAt:string|null }[];
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const timestamp=(v:unknown)=>typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v));
export function validateIsolatedTaskTelemetry(value:unknown,operationId:string|null):IsolatedTaskTelemetry|null {
 if(!record(value)||value.schema!==1||!operationId||value.operationId!==operationId||
    !/^[A-Za-z0-9_-]{8,80}$/.test(operationId)||typeof value.sequence!=="number"||
    !Number.isSafeInteger(value.sequence)||value.sequence<0||value.sequence>24||
    !timestamp(value.observedAt)||!Array.isArray(value.tasks)||value.tasks.length!==11)return null;
 const observedAt=value.observedAt as string;
 const tasks:IsolatedTaskTelemetry["tasks"]=[];
 let unresolved=false, skipped=false, transitions=0;
 for(let i=0;i<11;i++){
  const item=value.tasks[i];
  if(!record(item)||item.id!==i+1||item.label!==ISOLATED_TASK_LABELS[i]||
     typeof item.state!=="string"||!["queued","running","passed","failed","skipped"].includes(item.state))return null;
  const state=item.state as UpdateTaskState;
  if(unresolved&&state!=="queued")return null;
  if(state==="skipped"&&(i<2||i===10||i>2&&!skipped))return null;
  if(skipped&&i<10&&state!=="skipped"&&state!=="queued")return null;
  const startedAt=item.startedAt,finishedAt=item.finishedAt;
  if(state==="queued"?(startedAt!==null||finishedAt!==null):
     state==="skipped"?(startedAt!==null||!timestamp(finishedAt)):
     !timestamp(startedAt)||(state==="running"?finishedAt!==null:!timestamp(finishedAt)))return null;
  if(typeof startedAt==="string"&&Date.parse(startedAt)>Date.parse(observedAt)||
     typeof finishedAt==="string"&&(Date.parse(finishedAt)>Date.parse(observedAt)||
        typeof startedAt==="string"&&Date.parse(finishedAt)<Date.parse(startedAt)))return null;
  transitions+=state==="queued"?0:state==="passed"||state==="failed"?2:1;
  unresolved ||= state==="queued"||state==="running"||state==="failed";
  skipped ||= state==="skipped";
  tasks.push({id:i+1,label:ISOLATED_TASK_LABELS[i],state,startedAt:startedAt as string|null,finishedAt:finishedAt as string|null});
 }
 if(transitions!==value.sequence)return null;
 return {schema:1,operationId,sequence:value.sequence,observedAt,tasks};
}
interface PriorUpdate {
  action: string;
  state: string;
  deviceId: string;
  localOperationId: string | null;
  taskTelemetry?: unknown;
}

/** Derive bounded measurement samples from distinct, fully completed isolated
 * deployments on this device. Skips, partial results and other schemas cannot
 * stand in for a comparable successful run. Never use reported phase text. */
export function isolatedTaskHistory(history: readonly PriorUpdate[], deviceId: string, current: string): number[][] {
  const samples = ISOLATED_TASK_LABELS.map(() => [] as number[]);
  const seen = new Set([current]);
  for (const prior of history) {
    if (prior.action !== "update" || prior.state !== "succeeded" || prior.deviceId !== deviceId ||
        !prior.localOperationId || seen.has(prior.localOperationId)) continue;
    const snapshot = validateIsolatedTaskTelemetry(prior.taskTelemetry, prior.localOperationId);
    if (!snapshot || snapshot.tasks.some(task => task.state !== "passed")) continue;
    // An out-of-order clock or a below-resolution gate cannot supply a
    // duration. Keep only positive samples, without rounding up to one tick.
    const durations = snapshot.tasks.map(task => Date.parse(task.finishedAt!) - Date.parse(task.startedAt!));
    if (snapshot.tasks.some((task, i) => i > 0 && Date.parse(task.startedAt!) < Date.parse(snapshot.tasks[i-1].finishedAt!))) continue;
    seen.add(prior.localOperationId);
    durations.forEach((duration, i) => {
      if (duration > 0 && duration <= 55 * 60_000) samples[i].push(duration);
    });
    if (seen.size === 11) break; // Current ID plus ten recent comparable runs.
  }
  return samples.every(task => task.length >= 3) ? samples : [];
}

type ReceiptState = "running" | "succeeded" | "failed" | "rejected";

export function isolatedTaskEstimate(snapshot: IsolatedTaskTelemetry, state: ReceiptState, history: number[][] = []) {
 const observedAtMs=Date.parse(snapshot.observedAt);
 return estimateControlUpdate({
  tasks:snapshot.tasks.map((task,i)=>({id:String(task.id),stage:i,historicalDurationsMs:Array.isArray(history?.[i])?history[i]:[],allowSkip:i>=2&&i<10})),
  observations:snapshot.tasks.map(task=>({id:String(task.id),state:task.state,...(task.startedAt?{startedAtMs:Date.parse(task.startedAt)}:{})})),
  observedAtMs,nowMs:observedAtMs,staleAfterMs:30_000,operationState:state,finalReceiptVerified:state==="succeeded",
 });
}

export function isolatedTaskPercent(snapshot: IsolatedTaskTelemetry, state: ReceiptState) {
  return isolatedTaskEstimate(snapshot, state).percent;
}
/** Replayed identical snapshots can be acknowledged; stale or changed sequence cannot replace evidence. */
export function acceptIsolatedTaskTelemetry(previous:IsolatedTaskTelemetry|undefined,next:IsolatedTaskTelemetry):boolean {
 if(!previous)return true;
 if(previous.operationId!==next.operationId||next.sequence<previous.sequence||Date.parse(next.observedAt)<Date.parse(previous.observedAt))return false;
 if(next.sequence===previous.sequence)return JSON.stringify(previous)===JSON.stringify(next);
 return previous.tasks.every((task,i)=>{
  const n=next.tasks[i];
  if(task.state==="passed"||task.state==="failed"||task.state==="skipped")return JSON.stringify(task)===JSON.stringify(n);
  if(task.state==="running")return n.startedAt===task.startedAt&&["running","passed","failed"].includes(n.state);
  return true;
 });
}
