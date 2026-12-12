import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  classifyRelease, newerRelease, currentReleaseAvailability, verifyPackagedRelease,
  RELEASE_AVAILABILITY_TTL_MS
} from "../server/src/platform/control-release-availability.ts";

const valid=(version,hashChar="a")=>{
  const sourceHash=hashChar.repeat(64);
  return {
    product:"Halieus Game Room",version,sourceHash,algorithm:"sha256",
    fingerprint:"hgr-"+version+"-"+sourceHash.slice(0,16),
    integrityFileCount:592,
  };
};
const now="2026-11-03T04:00:00.000Z";
assert.equal(newerRelease("4.7.14","4.7.13"),true);
assert.equal(newerRelease("4.8.0","4.7.99"),true);
assert.equal(newerRelease("5.0.0","4.9.9"),true);
assert.equal(newerRelease("4.7.13","4.7.13"),false);
assert.equal(newerRelease("4.7.12","4.7.13"),false);
assert.equal(newerRelease("4.8.5","4.9.0"),false);
assert.equal(newerRelease("5.0.0","5.0.5"),false);
assert.equal(newerRelease("4.85","4.8.0"),false);
assert.equal(newerRelease("abc","4.7.13"),false);
assert.equal(newerRelease("4.8.5a","4.8.5"),true);
assert.equal(newerRelease("4.8.5b","4.8.5a"),true);
assert.equal(newerRelease("4.8.5","4.8.5a"),false);
assert.equal(newerRelease("4.8.6","4.8.5a"),true);
assert.equal(newerRelease("4.8.5aa","4.8.5"),false);
assert.equal(classifyRelease(valid("4.8.5a"),"4.8.5",valid("4.8.5").fingerprint).status,"available");
assert.equal(classifyRelease(valid("4.8.6"),"4.8.5a",valid("4.8.5a").fingerprint).status,"available");
assert.equal(RELEASE_AVAILABILITY_TTL_MS,300000);
const installedFingerprint="hgr-4.7.13-"+ "a".repeat(16);
const options=(doc,version="4.7.13",fingerprint=installedFingerprint)=>
  classifyRelease(doc,version,fingerprint,now);
assert.equal(options(valid("4.7.14")).status,"available");
assert.equal(options(valid("4.8.5")).status,"available");
assert.equal(options(valid("4.7.13")).status,"current");
assert.equal(options(valid("4.7.12")).status,"unverified","older main is never an upgrade");
assert.equal(options(valid("4.7.13","b")).status,"unverified","same version changed fingerprint is not an approved update");
assert.equal(options({...valid("4.8.0"),fingerprint:"forged"}).status,"unverified");
assert.equal(options({...valid("4.8.0"),sourceHash:"Z".repeat(64)}).status,"unverified");
assert.equal(options({...valid("4.8.0"),integrityFileCount:0}).status,"unverified");
assert.equal(options({...valid("4.8.0"),product:"Another product"}).status,"unverified");
assert.equal(options(null).status,"unverified");

let fetchCount=0;
const repo="elijahama/halieus-game-room", sha="a".repeat(40), parent="b".repeat(40);
const manifest=valid("99.0.0");
const run={head_sha:parent,head_branch:"main",path:".github/workflows/release-identity.yml",
  status:"completed",conclusion:"success",event:"push",repository:{full_name:repo},head_repository:{full_name:repo}};
const candidate=options(manifest);
function fetchFixture({packaging=run,pinned=manifest,headSha=sha}={}) {
  return async (url,options)=>{
    fetchCount++;
    assert.equal(options.redirect,"error");
    let value;
    if(url==="https://raw.githubusercontent.com/"+repo+"/main/RELEASE.json") value=manifest;
    else if(url==="https://api.github.com/repos/"+repo+"/commits/main")
      value={sha:headSha,parents:[{sha:parent}],commit:{message:"chore: refresh HGR release identity"}};
    else if(url==="https://raw.githubusercontent.com/"+repo+"/"+sha+"/RELEASE.json") value=pinned;
    else if(url==="https://api.github.com/repos/"+repo+"/actions/workflows/release-identity.yml/runs?branch=main&head_sha="+parent+"&per_page=10")
      value={workflow_runs:[packaging]};
    else throw new Error("Unexpected URL "+url);
    return {ok:true,json:async()=>value};
  };
}
assert.equal(await verifyPackagedRelease(candidate,fetchFixture()),true);
for (const packaging of [{...run,conclusion:"failure"},{...run,status:"in_progress"},{...run,head_sha:sha},{...run,head_branch:"feature"},{...run,event:"pull_request"},{...run,head_repository:{full_name:"fork/hgr"}}])
  assert.equal(await verifyPackagedRelease(candidate,fetchFixture({packaging})),false);
assert.equal(await verifyPackagedRelease(candidate,fetchFixture({pinned:valid("99.0.1")})),false);
assert.equal(await verifyPackagedRelease(candidate,fetchFixture({headSha:"invalid"})),false);
assert.equal(await verifyPackagedRelease(candidate,async()=>{throw Error("offline")}),false);
assert.equal((await currentReleaseAvailability(fetchFixture({packaging:{...run,status:"in_progress"}}))).status,"unverified");
fetchCount=0;
const response=await currentReleaseAvailability(fetchFixture());
assert.equal(response.status,"available");
assert.equal(response.candidateVersion,"99.0.0");
assert.equal((await currentReleaseAvailability(fetchFixture())).candidateVersion,"99.0.0");
assert.equal(fetchCount,4,"cache avoids continuous upstream fetches");
assert.equal((await currentReleaseAvailability(fetchFixture({packaging:{...run,status:"in_progress"}}),Date.now(),true)).status,"unverified","wake must bypass previous verified cache");
fetchCount=0;
const afterPackaging=fetchFixture();
const staleBranch=async (url,options)=>{
  if(url.endsWith("/main/RELEASE.json")) return {ok:true,json:async()=>valid("4.0.0")};
  return afterPackaging(url,options);
};
assert.equal((await currentReleaseAvailability(staleBranch,Date.now(),true)).status,"available",
  "A signed wake resolves the immutable current commit even while the raw main alias is stale");
assert.equal(fetchCount,3,"A wake needs only current head, pinned manifest and packaging receipt");
assert.equal((await currentReleaseAvailability(fetchFixture())).status,"available");
assert.equal(fetchCount,3,"The foreground notice reuses the verified background result");


const server=await readFile(new URL("../server/src/platform/control-cloud-ui-preload.ts",import.meta.url),"utf8");
const page=await readFile(new URL("../client/public/control/index.html",import.meta.url),"utf8");
const js=await readFile(new URL("../client/public/control/release-notice.js",import.meta.url),"utf8");
assert.match(server,/path === "\/control\/release-availability"/);
assert.match(server,/async function serveReleaseAvailability[\s\S]*if \(!hasAdmin\(request\)\)/);
assert.match(server,/sendJson\(response, 503, \{ ok: false, reason: "Release availability could not be verified\."/);
assert.match(page,/id="controlReleaseNotice"[\s\S]*id="controlReleaseReview"/);
assert.match(page,/release-notice\.js\?v=control-release-notice-3/);
assert.ok(page.indexOf("/control/release-notice.js?") < page.indexOf("/control/control.js?"),"Install the notice listener before Control can finish checking access");
assert.match(js,/credentials: "include"/);
assert.match(js,/release\.status !== "available"/);
assert.doesNotMatch(js,/innerHTML|location\.href|fetch\([^)]*,\s*\{\s*method:\s*"POST"/i);
console.log("PASS Control release availability: only valid newer merged-main RELEASE identity not dev PRs, same-version mismatch rejects, admin-only/no-store, cached GitHub discovery and read-only UI");
