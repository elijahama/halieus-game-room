import { readFileSync } from "node:fs";
import { deploymentBlocker, unverifiedRooms } from "../shared/platform/deployment-rooms.mjs";

const gate = ["maintenance announcement", "service activation"].includes(process.argv[2])
  ? " before " + process.argv[2] : "";
let blocker = unverifiedRooms;
try {
  const health = JSON.parse(readFileSync(0, "utf8"));
  if (health && typeof health === "object" && !Array.isArray(health)) {
    blocker = deploymentBlocker(health);
  }
} catch {
  // Never print a raw response, URL, parser error or partial room data.
}
if (blocker) {
  console.error(`[STOPPED] Oracle room check failed${gate}. ${blocker} Production remains running.`);
  process.exit(1);
}
console.log("Oracle pre-activation room check: all reported room counts are zero.");
