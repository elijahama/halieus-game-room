import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtemp,readFile,writeFile,rename,unlink,rm} from "node:fs/promises";
import {createServer} from "node:net";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
const candidate=resolve(import.meta.dirname,"..");
const baseline=process.env.HGR_LAB_BASELINE;
assert(baseline && baseline!==candidate,"Separate baseline worktree required");
const data=await mkdtemp(join(tmpdir(),"hgr-local-rollback-"));
const authFile=join(data,"maintenance.header");
let child,base,output="",checks=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const check=async(name,fn)=>{await fn();checks++;console.log("PASS "+name);};
async function start(root) {
 const port=await new Promise((ok,fail)=>{const s=createServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>ok(p));});});
 base="http://127.0.0.1:"+port;
 const env={};
 for(const k of ["SystemRoot","SYSTEMROOT","PATH","Path","TEMP","TMP","USERPROFILE","HOME"])if(process.env[k])env[k]=process.env[k];
 Object.assign(env,{NODE_ENV:"test",SERVE_CLIENT:"false",PORT:String(port),HALIEUS_BIND_HOST:"127.0.0.1",PUBLIC_APP_URL:base,CLIENT_ORIGINS:base,HALIEUS_DATA_DIR:data,HALIEUS_OWNER_BOOTSTRAP_FILE:join(data,"owner.txt"),ROOM_SAVE_PATH:join(data,"rooms.json"),HGR_INTERNAL_MAINTENANCE_AUTH_FILE:authFile});
 output="";
 child=spawn(process.execPath,["--import","tsx",resolve(root,"server/src/index.ts")],{cwd:resolve(root,"server"),env,windowsHide:true,stdio:"pipe"});
 child.stdout.on("data",d=>output+=d);child.stderr.on("data",d=>output+=d);
 for(let i=0;i<150;i++){if(child.exitCode!==null)throw Error("Local server exited "+child.exitCode);try{if((await fetch(base+"/health")).ok)return;}catch{}await pause(100);}
 throw Error("Local server unavailable");
}
async function stop(){if(!child)return;const c=child;child=undefined;if(c.exitCode===null){const exited=new Promise(r=>c.once("exit",r));c.kill();await exited;}}
async function post(path,body,headers={}){return fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});}
async function provision(){const value="Bearer "+randomBytes(32).toString("hex");const tmp=authFile+".tmp";await writeFile(tmp,"Authorization: "+value+"\n",{mode:0o600});await rename(tmp,authFile);return value;}
const privateCall=credential=>post("/internal/maintenance",{state:"clear"},credential?{Authorization:credential}:{});
const account=async(cookie)=>fetch(base+"/admin/public-access",{headers:{Cookie:cookie}});
try {
 await start(baseline);
 const initial=await (await fetch(base+"/health")).json();
 await check("baseline health and version",()=>{assert.equal(initial.version,"4.9.3");assert.equal(initial.status,"online");});
 const code=(await readFile(join(data,"owner.txt"),"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
 const owner=await post("/auth/setup-owner",{bootstrapCode:code,username:"rollbackowner",displayName:"Rollback Owner",password:"fixture-only-rollback-password"});
 assert.equal(owner.status,201);const cookie=owner.headers.get("set-cookie").split(";")[0];
 await check("baseline owner identity and session",async()=>assert.equal((await account(cookie)).status,200));
 await stop();await start(candidate);
 await check("candidate health with same disposable data",async()=>assert.equal((await (await fetch(base+"/health")).json()).status,"online"));
 await check("candidate preserves existing owner session",async()=>assert.equal((await account(cookie)).status,200));
 await check("absent credential fails closed",async()=>assert.equal((await privateCall()).status,403));
 const first=await provision();
 await check("new fixture credential accepted",async()=>assert.equal((await privateCall(first)).status,200));
 const second=await provision();
 await check("rotated old credential rejected",async()=>assert.equal((await privateCall(first)).status,403));
 await check("rotated new credential accepted",async()=>assert.equal((await privateCall(second)).status,200));
 await unlink(authFile);
 await check("revoked credential rejected",async()=>assert.equal((await privateCall(second)).status,403));
 await check("ordinary owner access survives credential revocation",async()=>assert.equal((await account(cookie)).status,200));
 await stop();await start(baseline);
 await check("baseline health restored",async()=>{const h=await(await fetch(base+"/health")).json();assert.equal(h.version,initial.version);assert.equal(h.releaseFingerprint,initial.releaseFingerprint);assert.equal(h.status,"online");});
 await check("existing owner session survives rollback",async()=>assert.equal((await account(cookie)).status,200));
 console.log("PASS "+checks+"/12 isolated lifecycle and application rollback checks");
} finally {await stop();await rm(data,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
