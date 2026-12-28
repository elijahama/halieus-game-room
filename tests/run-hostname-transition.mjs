// Opt-in loopback test. Use an approved Nginx and OpenSSL build on the lab host.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

const { HGR_LAB_NGINX_EXE: nginx, HGR_LAB_OPENSSL_EXE: openssl } = process.env;
assert.ok(isAbsolute(nginx || "") && isAbsolute(openssl || ""),
  "Set HGR_LAB_NGINX_EXE and HGR_LAB_OPENSSL_EXE to trusted absolute paths");
const dir = mkdtempSync(join(tmpdir(), "hgr-hostname-tls-"));
const key = join(dir, "key.pem");
const cert = join(dir, "cert.pem");
const options = { windowsHide: true, shell: false };
try {
  execFileSync(openssl, [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
    "-addext", "subjectAltName=IP:127.0.0.1,DNS:legacy.hgr.test,DNS:trial.hgr.test",
    "-keyout", key.replaceAll("\\", "/"), "-out", cert.replaceAll("\\", "/"),
  ], { ...options, stdio: ["ignore", "ignore", "pipe"], timeout: 30000 });
  execFileSync(process.execPath, [join(import.meta.dirname, "runtime-hostname-transition.mjs")], {
    ...options, stdio: "inherit", env: { ...process.env, HGR_LAB_TLS_DIR: dir, NODE_EXTRA_CA_CERTS: cert },
  });
} finally {
  rmSync(key, { force: true });
  rmSync(cert, { force: true });
  rmdirSync(dir);
}
