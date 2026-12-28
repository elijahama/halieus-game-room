import {spawn,execFileSync} from "node:child_process";
import {createServer} from "node:net";
import {request as tlsRequest} from "node:https";
import {mkdtemp,readFile,writeFile,mkdir,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const freePort=()=>new Promise((ok,fail)=>{const s=createServer();s.once("error",fail);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>ok(p));});});
export async function startTlsFixture(port){
 const exe=process.env.HGR_LAB_NGINX_EXE, tls=process.env.HGR_LAB_TLS_DIR;
 assert(exe&&tls,"Use a verified disposable nginx executable and test certificate");
 const dir=await mkdtemp(join(tmpdir(),"hgr-nginx33-"));
 const p=await freePort(), base="https://127.0.0.1:"+p;
 const clean=s=>s.replaceAll("\\","/");
 const prefix=clean(dir)+"/";
 const cert=clean(join(tls,"cert.pem")),key=clean(join(tls,"key.pem"));
 await mkdir(join(dir,"logs")); await mkdir(join(dir,"conf")); await mkdir(join(dir,"temp"));
 const template=await readFile(resolve(import.meta.dirname,"../deploy/oracle/nginx-halieus.remotewire.net.conf"),"utf8");
 const start=template.indexOf("server {",template.indexOf("server {")+1);
 assert(start>0);
 let block=template.slice(start).replace("listen 443 ssl http2;","listen 127.0.0.1:"+p+" ssl;").replace(/\s*listen \[::\]:443 ssl http2;/,"").replace("server_name halieus.remotewire.net;","server_name 127.0.0.1;").replace("proxy_pass http://127.0.0.1:3000;","proxy_pass http://127.0.0.1:"+port+";").replace("# TLS certificate directives are supplied by the Oracle host/certbot setup.",'ssl_certificate "'+cert+'";\n ssl_certificate_key "'+key+'";\n ssl_protocols TLSv1.2 TLSv1.3;');
 assert(block.includes("127.0.0.1:"+p+" ssl;")&&!block.includes("listen [::]")&&!block.includes("listen 443")&&block.includes("127.0.0.1:"+port+";"));
 const config="worker_processes 1;\nerror_log logs/error.log;\npid logs/nginx.pid;\nevents { worker_connections 128; }\nhttp { access_log logs/access.log;\n"+block+"\n}\n";
 const conf=join(dir,"conf","nginx.conf");
 await writeFile(conf,config);
 const args=["-p",prefix,"-c","conf/nginx.conf"];
 let child;
 try{
  execFileSync(exe,[...args,"-t"],{windowsHide:true,stdio:"pipe"});
  console.log("PASS actual Nginx configuration syntax");
  child=spawn(exe,[...args,"-g","daemon off;"],{windowsHide:true,stdio:"ignore"});
  for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error("Nginx terminated");try{const r=await fetch(base+"/health");if(r.ok||r.status===502)break;}catch{}if(i===99)throw Error("Nginx upstream not ready");await pause(150);}
  return {base,async verifyUntrusted(){
   await assert.rejects(new Promise((ok,fail)=>{const r=tlsRequest(base+"/health",{ca:[],rejectUnauthorized:true},res=>{res.resume();ok(res.statusCode);});r.once("error",fail);r.end();}),/self.signed|unable to verify|certificate/i);
  },async close(){
   if(child.exitCode===null){try{execFileSync(exe,[...args,"-s","quit"],{windowsHide:true,stdio:"pipe"});}catch{} await Promise.race([new Promise(r=>child.once("exit",r)),pause(3000)]);if(child.exitCode===null){child.kill();await pause(300);}}
   await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }};
 }catch(e){if(child&&child.exitCode===null){child.kill();await pause(300);}await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});throw e;}
}
