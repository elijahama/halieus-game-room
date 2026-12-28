import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Request } from "express";

const DEFAULT_AUTH_FILE = "/etc/halieus-game-room/maintenance-auth.header";
const TOKEN = /^Bearer ([a-f0-9]{64})$/;
const FILE_HEADER = /^Authorization: Bearer ([a-f0-9]{64})$/;
const PROXY_HEADERS = ["forwarded", "x-forwarded-for", "x-forwarded-host",
  "x-forwarded-proto", "x-forwarded-port", "x-real-ip", "cf-connecting-ip"];

// Local transport is necessary, but is not caller authentication. Only the
// deployment service gets the dedicated credential; it is never a browser token.
export function isPrivateMaintenanceAuthorized(
  request: Pick<Request, "socket" | "headers">,
  authFile = process.env.HGR_INTERNAL_MAINTENANCE_AUTH_FILE || DEFAULT_AUTH_FILE,
): boolean {
  const address = request.socket.remoteAddress;
  if (address !== "127.0.0.1" && address !== "::1" && address !== "::ffff:127.0.0.1") return false;
  if (PROXY_HEADERS.some(name => request.headers[name] !== undefined)) return false;
  const supplied = typeof request.headers.authorization === "string"
    ? TOKEN.exec(request.headers.authorization)?.[1] : undefined;
  if (!supplied) return false;
  try {
    const expected = FILE_HEADER.exec(readFileSync(authFile, "utf8").trim())?.[1];
    return !!expected && timingSafeEqual(Buffer.from(supplied, "hex"), Buffer.from(expected, "hex"));
  } catch { return false; }
}
