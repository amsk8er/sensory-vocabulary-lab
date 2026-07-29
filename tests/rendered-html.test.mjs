import assert from "node:assert/strict";
import test from "node:test";

async function request(path = "/", init) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, init),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the vocabulary laboratory", async () => {
  const response = await request();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>词汇感官实验室<\/title>/i);
  assert.match(html, /正在铺开画纸/);
  assert.match(html, /\/app\.js/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/i);
});

test("reports demo mode without exposing credentials", async () => {
  const response = await request("/api/health");
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.mode, "demo");
  assert.equal(payload.status, "ok");
  assert.equal("apiKey" in payload, false);
});

test("serves the three-word demonstration pack", async () => {
  const response = await request("/api/demo");
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload.words.map((item) => item.word), ["pour", "individual", "transfer"]);
});
