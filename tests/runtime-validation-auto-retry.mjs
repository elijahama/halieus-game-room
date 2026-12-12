import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
const dir=await mkdtemp(resolve(tmpdir(),"hgr-retry-")),runner=resolve(import.meta.dirname,"../scripts/run-validation-with-retry.mjs");
try{
 await mkdir(resolve(dir,"tests"));
 await writeFile(resolve(dir,"tests/flaky.mjs"),'import {existsSync,writeFileSync} from "node:fs"; if(!existsSync("attempt")){writeFileSync("attempt","1");console.error("fetch ECONNRESET");process.exit(1);}writeFileSync("attempt","2");');
 const flaky=spawnSync(process.execPath,[runner,"node","tests/flaky.mjs"],{cwd:dir,encoding:"utf8",timeout:15000});
 assert.equal(flaky.status,0,flaky.stderr);assert.equal(await readFile(resolve(dir,"attempt"),"utf8"),"2");assert.match(flaky.stderr,/automatically rerunning once/);
 await writeFile(resolve(dir,"tests/fail.mjs"),'import {appendFileSync} from "node:fs";appendFileSync("fail-count","1");console.error("EAI_AGAIN");process.exit(7);');
 const fail=spawnSync(process.execPath,[runner,"node","tests/fail.mjs"],{cwd:dir,encoding:"utf8",timeout:15000});
 assert.equal(fail.status,7);assert.equal(await readFile(resolve(dir,"fail-count"),"utf8"),"11");assert.match(fail.stderr,/Repeated failure/);
 for(const [i,message] of ["1 high severity vulnerability","8 vulnerabilities (5 high)","error TS2345","AssertionError: ECONNRESET","unknown failure"].entries()){
  await writeFile(resolve(dir,"tests/deterministic.mjs"),'import {appendFileSync} from "node:fs";appendFileSync("fixed-'+i+'","1");console.error('+JSON.stringify(message)+');process.exit(3);');
  const blocked=spawnSync(process.execPath,[runner,"node","tests/deterministic.mjs"],{cwd:dir,encoding:"utf8",timeout:10000});
  assert.equal(blocked.status,3);
  assert.equal(await readFile(resolve(dir,"fixed-"+i),"utf8"),"1");
  assert.match(blocked.stderr,/No retryable transport failure/);
 }
 const forbidden=spawnSync(process.execPath,[runner,"npm","run","deploy"],{cwd:dir,encoding:"utf8"});
 assert.equal(forbidden.status,2);
 console.log("PASS automatic validation retry: transient recovery, bounded persistent failure, deployment excluded");
}finally{await rm(dir,{recursive:true,force:true});}
