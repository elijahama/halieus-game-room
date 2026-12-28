import {createServer, request as tlsRequest} from "node:https";
import {request as httpRequest} from "node:http";
import {connect as tcpConnect} from "node:net";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import assert from "node:assert/strict";

export async function startTlsFixture(port) {
 const dir=process.env.HGR_LAB_TLS_DIR;
 assert(dir,"A disposable certificate directory is required");
 const key=await readFile(join(dir,"key.pem")), cert=await readFile(join(dir,"cert.pem"));
 const connections=new Set(), counts={polling:0,upgrades:0};
 const track=s=>{connections.add(s);s.once("close",()=>connections.delete(s));return s;};
 const headers=req=>{
  const h={...req.headers};
  for(const name of ["forwarded","x-forwarded-for","x-forwarded-host","x-forwarded-proto","x-real-ip","cf-connecting-ip"])delete h[name];
  return {...h,"x-forwarded-for":"192.0.2.17","x-forwarded-proto":"https","x-real-ip":"192.0.2.17"};
 };
 const proxy=createServer({key,cert,minVersion:"TLSv1.2"},(req,res)=>{
  const pathname=new URL(req.url,"https://fixture.invalid").pathname;
  if(/^\/internal\/maintenance(?:\/|$)/i.test(pathname)){res.writeHead(404,{"Cache-Control":"no-store"}).end();return;}
  if(pathname==="/socket.io/" && req.url.includes("transport=polling"))counts.polling++;
  const upstream=httpRequest({host:"127.0.0.1",port,path:req.url,method:req.method,headers:headers(req)},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
  upstream.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
 });
 proxy.on("connection",track);
 proxy.on("upgrade",(req,socket,head)=>{
  counts.upgrades++;const target=track(tcpConnect(port,"127.0.0.1"));
  target.once("connect",()=>{
   const lines=[req.method+" "+req.url+" HTTP/1.1"];
   for(const [k,v] of Object.entries(headers(req)))for(const value of Array.isArray(v)?v:[v])lines.push(k+": "+value);
   target.write(lines.join("\r\n")+"\r\n\r\n");if(head.length)target.write(head);
   socket.pipe(target);target.pipe(socket);
  });
  target.on("error",()=>socket.destroy());socket.on("error",()=>target.destroy());
  socket.once("close",()=>target.destroy());target.once("close",()=>socket.destroy());
 });
 await new Promise((ok,fail)=>{proxy.once("error",fail);proxy.listen(0,"127.0.0.1",ok);});
 const base="https://127.0.0.1:"+proxy.address().port;
 return {base,counts,async verifyUntrusted(){
  await assert.rejects(new Promise((ok,fail)=>{const req=tlsRequest(base+"/health",{ca:[],rejectUnauthorized:true},res=>{res.resume();ok(res.statusCode);});req.once("error",fail);req.end();}),/self.signed|unable to verify|certificate/i);
 },async close(){for(const s of connections)s.destroy();await new Promise(r=>proxy.close(r));}};
}
