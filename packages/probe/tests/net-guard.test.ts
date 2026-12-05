import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import { HostRateLimiter, isBlockedAddress, readBody, safeRequest } from "../src/net/guard";

test("blocks private, loopback, link-local, metadata and mapped addresses", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "224.0.0.1"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
});

test("allows public addresses", () => {
  for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) assert.equal(isBlockedAddress(ip), false, ip);
});

const servers: http.Server[] = [];
const listen = (handler: http.RequestListener) => new Promise<{ url: string; port: number }>((resolve) => {
  const s = http.createServer(handler).listen(0, "127.0.0.1", () => {
    servers.push(s);
    const port = (s.address() as { port: number }).port;
    resolve({ url: `http://127.0.0.1:${port}`, port });
  });
});
after(() => servers.forEach((s) => s.close()));
const allowLoopbackOnly = (ip: string) => ip === "127.0.0.1";

test("refuses loopback by default, with a reason code", async () => {
  const { url } = await listen((_q, r) => r.end("ok"));
  await assert.rejects(() => safeRequest(url, { allowHttp: true }), (e: { code?: string }) => e.code === "blocked_address");
});

test("refuses literal metadata address and localhost names", async () => {
  await assert.rejects(() => safeRequest("https://169.254.169.254/latest", {}), (e: { code?: string }) => e.code === "blocked_address");
  await assert.rejects(() => safeRequest("https://localhost/", {}), (e: { code?: string }) => e.code === "blocked_address");
});

test("refuses http unless allowed, and URLs with credentials", async () => {
  await assert.rejects(() => safeRequest("http://example.com/", {}), (e: { code?: string }) => e.code === "scheme_not_allowed");
  await assert.rejects(() => safeRequest("https://user:pw@example.com/", {}), (e: { code?: string }) => e.code === "credentials_in_url");
});

test("reads a body and caps its size", async () => {
  const { url } = await listen((_q, r) => r.end("x".repeat(5000)));
  const res = await safeRequest(url, { allowHttp: true, allowAddress: allowLoopbackOnly });
  assert.equal(res.status, 200);
  await assert.rejects(() => readBody(res, 1000), (e: { code?: string }) => e.code === "body_too_large");
});

test("does not follow a redirect to a blocked address", async () => {
  const { url } = await listen((_q, r) => { r.statusCode = 302; r.setHeader("location", "http://169.254.169.254/latest"); r.end(); });
  await assert.rejects(() => safeRequest(url, { allowHttp: true, allowAddress: allowLoopbackOnly }), (e: { code?: string }) => e.code === "blocked_address");
});

test("follows a bounded number of redirects", async () => {
  const { url } = await listen((q, r) => {
    if (q.url === "/end") return r.end("done");
    r.statusCode = 302; r.setHeader("location", "/end"); r.end();
  });
  const res = await safeRequest(url + "/start", { allowHttp: true, allowAddress: allowLoopbackOnly });
  assert.equal((await readBody(res, 100)).toString(), "done");
  const loop = await listen((_q, r) => { r.statusCode = 302; r.setHeader("location", "/"); r.end(); });
  await assert.rejects(() => safeRequest(loop.url, { allowHttp: true, allowAddress: allowLoopbackOnly, maxRedirects: 3 }), (e: { code?: string }) => e.code === "too_many_redirects");
});

test("times out a server that never answers", async () => {
  const { url } = await listen(() => {});
  await assert.rejects(() => safeRequest(url, { allowHttp: true, allowAddress: allowLoopbackOnly, timeoutMs: 150 }), (e: { code?: string }) => e.code === "timeout");
});

test("rate limiter spaces requests to the same host and not to others", async () => {
  const rl = new HostRateLimiter(80);
  const t0 = Date.now();
  await rl.wait("a.example"); await rl.wait("a.example"); await rl.wait("a.example");
  assert.ok(Date.now() - t0 >= 150, "three calls to one host take at least two intervals");
  const t1 = Date.now();
  await rl.wait("b.example");
  assert.ok(Date.now() - t1 < 60, "another host is not delayed");
});
