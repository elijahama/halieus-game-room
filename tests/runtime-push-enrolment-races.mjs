import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import webPush from "web-push";
import { once } from "node:events";

const root = await mkdtemp(join(tmpdir(), "hgr-push-races-"));
process.env.HALIEUS_DATA_DIR = root;
const { initializePushNotifications, registerPushRoutes, sendHgrPush } =
  await import("../server/src/platform/pushNotifications.ts");
const original = webPush.sendNotification;
let server;
const members = new Map([["first", "player"], ["next", "player"], ["staff", "admin"]]);
const endpoint = "https://fcm.googleapis.com/fcm/send/test-fixture-only";
const keys = { p256dh: "A".repeat(87), auth: "B".repeat(22) };
const post = async (id, path, body) => {
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/accounts/push/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", "x-test-account": id },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...await response.json() };
};
const enrol = async (id, topics = ["messages"]) => {
  assert.equal((await post(id, "subscribe", { subscription: { endpoint, keys }, topics })).status, 200);
};
const status = id => post(id, "status", { endpoint });
const notice = { topic: "messages", title: "Test", body: "Test", tag: "test", url: "/?inbox=1" };
const failures = [];
async function check(name, scenario) {
  try { await scenario(); console.log("PASS", name); }
  catch (error) { failures.push(error); console.error("FAIL", name, error.message); }
}
try {
  assert.equal(await initializePushNotifications(), true);
  const app = express();
  app.use(express.json());
  registerPushRoutes(app, req => {
    const id = req.headers["x-test-account"];
    return members.has(id) ? { id, role: members.get(id) } : null;
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  for (const [code, newOwner] of [[410, "next"], [404, "first"]]) {
    await check("late " + code + " preserves a replacement subscription after restart", async () => {
      await enrol("first");
      let expired, started = false;
      webPush.sendNotification = () => new Promise((_, reject) => {
        started = true;
        expired = () => reject({ statusCode: code });
      });
      const sending = sendHgrPush(["first"], notice);
      assert.equal(started, true, "Gateway must have an outstanding request");
      try { await enrol(newOwner, ["invites"]); }
      finally { expired(); await sending; }
      assert.equal(await initializePushNotifications(), true);
      assert.deepEqual((await status(newOwner)).topics, ["invites"]);
      if (newOwner !== "first") assert.equal((await status("first")).enabled, false);
    });
  }
  await check("gateway retry and final removal apply to the current device", async () => {
    await enrol("first");
    for (const code of [503, 410]) {
      webPush.sendNotification = async () => { throw { statusCode: code }; };
      await sendHgrPush(["first"], notice);
      assert.equal(await initializePushNotifications(), true);
      assert.equal((await status("first")).enabled, code === 503);
    }
  });
  await check("a former administrator cannot trigger a Control test notification", async () => {
    let calls = 0;
    webPush.sendNotification = async () => { calls++; return {}; };
    await enrol("staff", ["operations"]);
    members.set("staff", "player");
    assert.equal((await post("staff", "test", { endpoint })).status, 403);
    assert.equal(calls, 0);
    members.set("staff", "admin");
    assert.equal((await post("staff", "test", { endpoint })).status, 200);
    assert.equal(calls, 1);
  });
  if (failures.length) throw new AggregateError(failures, "Push enrolment regressions");
} finally {
  webPush.sendNotification = original;
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
