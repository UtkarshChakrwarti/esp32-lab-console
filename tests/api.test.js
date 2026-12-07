import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAddress, parsePorts, DeviceAPI } from "../docs/api.js";
test("local USB QA bridge uses loopback address space", async () => {
  let space;
  const api = new DeviceAPI("http://127.0.0.1:8766", "test", async (_url, options) => {
    space = options.targetAddressSpace;
    return { ok: true, json: async () => ({}) };
  });
  await api.request("status");
  assert.equal(space, "loopback");
});
test("local addresses accepted; remote and credential-bearing addresses rejected", () => {
  assert.equal(normalizeAddress("http://192.168.4.1/"), "http://192.168.4.1");
  assert.equal(normalizeAddress("http://172.20.0.1"), "http://172.20.0.1");
  for (const url of [
    "https://example.com",
    "http://192.168.4.1.evil.test",
    "http://u:p@192.168.4.1",
    "http://192.168.4.1/path",
    "http://172.32.0.1",
    "javascript:alert(1)",
  ])
    assert.throws(() => normalizeAddress(url));
});
test("TCP port limits and malformed input rejected", () => {
  assert.deepEqual(parsePorts("22, 80,443"), [22, 80, 443]);
  for (const value of [
    "",
    "0",
    "65536",
    "22,22",
    "22,",
    "1-100",
    "22x",
    Array.from({ length: 17 }, (_, i) => i + 1).join(","),
  ])
    assert.throws(() => parsePorts(value));
});
test("requests send token directly to device and avoid caching or cookies", async () => {
  let captured;
  const api = new DeviceAPI(
    "http://192.168.4.1",
    "test-token",
    async (url, options) => {
      captured = { url, options };
      return { ok: true, json: async () => ({ started: true }) };
    },
  );
  assert.deepEqual(await api.request("wifi/scan", {}), { started: true });
  assert.equal(captured.url, "http://192.168.4.1/api/wifi/scan");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers["X-Device-Token"], "test-token");
  assert.equal(captured.options.credentials, "omit");
  assert.equal(captured.options.cache, "no-store");
  assert.equal(captured.options.targetAddressSpace, "local");
});
test("authentication failure surfaced", async () => {
  const api = new DeviceAPI("http://192.168.4.1", "invalid", async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: "Invalid token" }),
  }));
  await assert.rejects(() => api.request("status"), /Invalid token/);
});
