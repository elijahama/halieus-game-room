import {spawn} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";


// Only fixed validation/install commands are accepted. Never deploy or mutate a
// production service through this retry runner. Explicit cancellation stops it.
const [command,...args]=process.argv.slice(2);
const approved=command==="node"&&args.length===1&&/^(scripts|tests)\/[a-z0-9.-]+\.mjs$/i.test(args[0])
 ||command==="npm"&&(args.length===1&&args[0]==="ci"||args.length===2&&args[0]==="run"&&/^(test:[a-z0-9:-]+|prepare:release|validate:release|typecheck|build)$/i.test(args[1])||args.join(" ")==="audit --audit-level=high")
 ||command==="npx"&&args.join(" ")==="playwright install chromium";
if(!approved){console.error("Unsupported validation command.");process.exit(2);}
let child=null,stopping=false;
for(const signal of ["SIGINT","SIGTERM"]){process.on(signal,()=>{stopping=true;child?.kill(signal);});}
async function execute(){
 const executable=command==="node"?process.execPath:command;
 return new Promise(done=>{
  try{
   const useShell=process.platform==="win32"&&command!=="node";
   child=spawn(executable,args,{stdio:["inherit","pipe","pipe"],shell:useShell,windowsHide:true});
   // Keep complete logs, but bound the diagnostic window. An audit finding,
   // compiler error or failed assertion needs a source change, never a retry.
   let tail="";
   for(const [from,to] of [[child.stdout,process.stdout],[child.stderr,process.stderr]]){
    from.on("data",chunk=>{tail=(tail+chunk).slice(-16384);});
    from.pipe(to,{end:false});
   }
   child.once("error",error=>{console.error(error.message);done({code:1,signal:null});});
   child.once("close",(code,signal)=>done({code,signal,tail}));
  }catch(error){console.error(error);done({code:1,signal:null});}
 });
}
const maximum=2;
for(let attempt=1;attempt<=maximum&&!stopping;attempt++){
 console.log("[validation] Attempt "+attempt+"/"+maximum+": "+command+" "+args.join(" "));
 const result=await execute();child=null;
 if(stopping||result.signal==="SIGINT"||result.signal==="SIGTERM"||result.code===130||result.code===143){process.exitCode=130;break;}
 if(result.code===0){process.exitCode=0;break;}
 process.exitCode=result.code||1;
 const detail=result.tail??"";
 const deterministic=/AssertionError|ERR_ASSERTION|SyntaxError|error TS\d{4}|\d+ (?:high |critical )?vulnerabilit(?:y|ies)\b|EINTEGRITY|ERESOLVE|ELOCKVERIFY|EACCES/i;
 const transient=/\b(?:EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK_CHANGED|UND_ERR_CONNECT_TIMEOUT|E429|E50[234])\b|(?:HTTP|status(?: code)?|server returned code)\s*[:=]?\s*(?:429|50[234])\b|socket hang up/i;
 if(!transient.test(detail)||deterministic.test(detail)||result.signal){
  console.error("[validation] No retryable transport failure. Diagnose the failure before running again.");
  break;
 }
 if(attempt<maximum){console.warn("[validation] Failed; automatically rerunning once. First failure remains in the logs.");await delay(2000);}
 else console.error("[validation] Repeated failure; fix the underlying problem before another run.");
}
