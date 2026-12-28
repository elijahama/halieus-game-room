import assert from "node:assert/strict";
import { isPrivateMaintenanceAuthorized } from "../server/src/platform/privateMaintenance.ts";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, unlink } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { connect as tcpConnect, createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { io } from "socket.io-client";

const root=resolve(import.meta.dirname,"..");
const data=await mkdtemp(join(tmpdir(),"hgr-private-boundary-"));
const authFile=join(data,"private.header");
const token=randomBytes(32).toString("hex");
const credential="Bearer "+token;
await writeFile(authFile,"Authorization: "+credential+"\n",{mode:0o600});
const port=await new Promise((ok,fail)=>{
 const s=netServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>ok(p));});
});
const direct="http://127.0.0.1:"+port;
const sockets=[],connections=new Set();
const env={};
for(const key of ["SystemRoot","SYSTEMROOT","PATH","Path","TEMP","TMP","USERPROFILE","HOME"])if(process.env[key])env[key]=process.env[key];
Object.assign(env,{NODE_ENV:"test",PORT:String(port),HALIEUS_BIND_HOST:"127.0.0.1",SERVE_CLIENT:"false",
 HALIEUS_DATA_DIR:data,HALIEUS_OWNER_BOOTSTRAP_FILE:join(data,"owner.txt"),ROOM_SAVE_PATH:join(data,"rooms.json"),
 HGR_INTERNAL_MAINTENANCE_AUTH_FILE:authFile,PUBLIC_APP_URL:"http://127.0.0.1",CLIENT_ORIGINS:"http://127.0.0.1"});
const child=spawn(process.execPath,["--import","tsx",resolve(root,"server/src/index.ts")],{cwd:resolve(root,"server"),env,windowsHide:true,stdio:"pipe"});
let output="";
child.stdout.on("data",x=>output+=x);child.stderr.on("data",x=>output+=x);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let ingressBlocks=true;
const headersFor=req=>{
 const h={...req.headers};
 for(const name of ["forwarded","x-forwarded-for","x-forwarded-host","x-forwarded-proto","x-real-ip","cf-connecting-ip"])delete h[name];
 return {...h,"x-forwarded-for":"192.0.2.17","x-forwarded-proto":"https","x-real-ip":"192.0.2.17"};
};
// Test-only loopback HTTP proxy; simulated HTTPS scheme, not a TLS test.
const proxy=createServer((req,res)=>{
 if(ingressBlocks && /^\/internal\/maintenance(?:\/|$)/i.test(new URL(req.url,"http://fixture.test").pathname)){
  res.writeHead(404,{"Cache-Control":"no-store"}).end();return;
 }
 const upstream=httpRequest({host:"127.0.0.1",port,path:req.url,method:req.method,headers:headersFor(req)},r=>{
  res.writeHead(r.statusCode,r.headers);r.pipe(res);
 });
 upstream.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end();});
 req.pipe(upstream);
});
proxy.on("connection",s=>{connections.add(s);s.once("close",()=>connections.delete(s));});
proxy.on("upgrade",(req,socket,head)=>{
 const target=tcpConnect(port,"127.0.0.1");
 connections.add(target);target.once("close",()=>connections.delete(target));
 target.once("connect",()=>{
  const lines=[req.method+" "+req.url+" HTTP/1.1"];
  for(const [k,v] of Object.entries(headersFor(req)))for(const value of Array.isArray(v)?v:[v])lines.push(k+": "+value);
  target.write(lines.join("\r\n")+"\r\n\r\n");if(head.length)target.write(head);
  socket.pipe(target);target.pipe(socket);
 });
 target.on("error",()=>socket.destroy());socket.on("error",()=>target.destroy());
 socket.once("close",()=>target.destroy());target.once("close",()=>socket.destroy());
});
await new Promise(r=>proxy.listen(0,"127.0.0.1",r));
const base="http://127.0.0.1:"+proxy.address().port;
let checks=0;
function check(name,fn){return Promise.resolve().then(fn).then(()=>{checks++;console.log("PASS "+name);});}
async function post(url,path,body,headers={}){
 const r=await fetch(url+path,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
 return {status:r.status,headers:r.headers,body:await r.text()};
}
const path="/internal/maintenance";
async function socket(transport,cookie){
 const s=io(base,{transports:[transport],forceNew:true,reconnection:false,timeout:4000,extraHeaders:cookie?{Cookie:cookie}:{}});
 sockets.push(s);await new Promise((ok,fail)=>{s.once("connect",ok);s.once("connect_error",fail);});
 assert.equal(s.io.engine.transport.name,transport);return s;
}
const ack=(s,event,payload)=>new Promise((ok,fail)=>s.timeout(5000).emit(event,payload,(e,v)=>e?fail(e):ok(v)));
try {
 let ready=false;
 for(let i=0;i<150;i++){if(child.exitCode!==null)throw Error("Fixture server exited: "+output);try{if((await fetch(direct+"/health")).ok){ready=true;break;}}catch{}await pause(100);}
 assert(ready,"Fixture server unavailable");
 await check("public proxy health",async()=>assert.equal((await fetch(base+"/health")).status,200));
 await check("direct guard checks peer and forwarding headers independently",async()=>{
   const allowed=(remoteAddress,extra={})=>isPrivateMaintenanceAuthorized({
     socket:{remoteAddress},headers:{authorization:credential,...extra},
   },authFile);
   for(const ip of ["127.0.0.1","::1","::ffff:127.0.0.1"])assert.equal(allowed(ip),true);
   for(const ip of ["192.0.2.10","::ffff:192.0.2.10","2001:db8::2",undefined])assert.equal(allowed(ip),false);
   for(const name of ["forwarded","x-forwarded-for","x-forwarded-host","x-forwarded-proto",
     "x-forwarded-port","x-real-ip","cf-connecting-ip"])assert.equal(allowed("127.0.0.1",{[name]:""}),false);
 });
 await check("uncredentialed direct operation denied",async()=>assert.equal((await post(direct,path,{state:"clear"})).status,403));
 await check("incorrect credential denied",async()=>assert.equal((await post(direct,path,{state:"clear"},{Authorization:"Bearer "+"0".repeat(64)})).status,403));
 await check("authorized direct operation preserved",async()=>assert.equal((await post(direct,path,{state:"clear"},{Authorization:credential})).status,200));
 await check("public ingress blocks maintenance",async()=>assert.equal((await post(base,path,{state:"clear"})).status,404));
 await check("public ingress blocks with credential",async()=>assert.equal((await post(base,path,{state:"clear"},{Authorization:credential})).status,404));
 ingressBlocks=false;
 await check("application rejects forwarded maintenance independently",async()=>assert.equal((await post(base,path,{state:"clear"},{Authorization:credential})).status,403));
 ingressBlocks=true;
 await unlink(authFile);
 await check("missing credential file fails closed",async()=>assert.equal((await post(direct,path,{state:"clear"},{Authorization:credential})).status,403));
 await writeFile(authFile,"Authorization: "+credential+"\n",{mode:0o600});
 await check("maintenance responses prohibit caching",async()=>assert.equal((await post(direct,path,{state:"clear"},{Authorization:credential})).headers.get("cache-control"),"no-store"));
 const code=(await readFile(join(data,"owner.txt"),"utf8")).match(/OWNER-[A-Z0-9-]+/)[0];
 const owner=await post(base,"/auth/setup-owner",{bootstrapCode:code,username:"proxyowner",displayName:"Proxy Owner",password:"fixture-only-password-2026"});
 await check("real proxied account setup",()=>assert.equal(owner.status,201));
 const cookie=owner.headers.get("set-cookie");
 await check("proxy scheme gives secure host-only session",()=>{assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Lax/i);assert.match(cookie,/; Secure/i);assert.doesNotMatch(cookie,/; Domain=/i);});
 await check("owner authentication through proxy",async()=>assert.equal((await fetch(base+"/admin/public-access",{headers:{Cookie:cookie.split(";")[0]}})).status,200));
 const s1=await socket("polling",cookie.split(";")[0]);
 await check("real Socket.IO polling through proxy",()=>assert.equal(s1.connected,true));
 const s2=await socket("websocket",cookie.split(";")[0]);
 await check("real Socket.IO WebSocket through proxy",()=>assert.equal(s2.connected,true));
 await check("real game creation over proxied socket",async()=>assert.equal((await ack(s1,"connect-four:create",{code:"PXY431",playerName:"Fixture Host",matchMode:"casual",bestOf:1})).ok,true));
 await check("unauthorized owner route remains blocked",async()=>assert.equal((await fetch(base+"/admin/public-access")).status,403));
 assert.equal(checks,17);
 console.log("PASS "+checks+"/17 HGR private-boundary application checks");
} finally {
 for(const s of sockets)s.disconnect();
 for(const s of connections)s.destroy();
 await new Promise(r=>proxy.close(r));
 if(child.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}
 await rm(data,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
