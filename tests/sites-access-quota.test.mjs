import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import worker from "../dist/server/index.js";

function createDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE access_failures (
      window_key TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      failures INTEGER DEFAULT 0 NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
      PRIMARY KEY(window_key, visitor_hash)
    );
    CREATE TABLE image_usage (
      day TEXT NOT NULL,
      scope TEXT NOT NULL,
      count INTEGER DEFAULT 0 NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
      PRIMARY KEY(day, scope)
    );
  `);

  class MockStatement {
    constructor(sql, parameters = []) {
      this.sql = sql;
      this.parameters = parameters;
    }

    bind(...parameters) {
      return new MockStatement(this.sql, parameters);
    }

    async first() {
      return sqlite.prepare(this.sql).get(...this.parameters) || null;
    }

    async run() {
      const result = sqlite.prepare(this.sql).run(...this.parameters);
      return { meta: { changes: Number(result.changes) } };
    }
  }

  return {
    sqlite,
    d1: {
      prepare(sql) {
        return new MockStatement(sql);
      },
      async batch(statements) {
        return Promise.all(statements.map((statement) => statement.run()));
      },
    },
  };
}

test("access code gates paid routes and image quotas fail closed", async () => {
  const { sqlite, d1 } = createDatabase();
  const env = {
    DB: d1,
    VOCAB_ACCESS_CODE: "TEST-CODE",
    VOCAB_SESSION_SECRET: "local-test-session-secret-123456789",
    VOCAB_QUOTA_SALT: "local-test-quota-salt",
    VOCAB_VISITOR_DAILY_LIMIT: "5",
    VOCAB_GLOBAL_DAILY_LIMIT: "30",
    AIGOCODE_API_KEY: "test-only",
  };
  const context = { waitUntil() {}, passThroughOnException() {} };
  const baseHeaders = { "user-agent": "quota-test", "cf-connecting-ip": "203.0.113.8" };
  const api = (path, init = {}) => worker.fetch(new Request(`https://example.test${path}`, {
    ...init,
    headers: { ...baseHeaders, ...(init.headers || {}) },
  }), env, context);

  let response = await api("/api/health");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).styleVersion, "embodied-deadpan-v2");

  response = await api("/api/access");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).authorized, false);

  response = await api("/api/plan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ words: ["pour"], level: "PET" }),
  });
  assert.equal(response.status, 401);

  response = await api("/api/access", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "WRONG" }),
  });
  assert.equal(response.status, 401);

  response = await api("/api/access", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "TEST-CODE" }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  assert.equal((await response.json()).quota.visitorRemaining, 5);

  const originalFetch = globalThis.fetch;
  const upstreamRequests = [];
  let upstreamFails = true;
  globalThis.fetch = async (url, init = {}) => {
    upstreamRequests.push({
      url: String(url),
      headers: new Headers(init.headers),
      payload: JSON.parse(String(init.body || "{}")),
    });
    if (upstreamFails) {
      upstreamFails = false;
      return new Response(JSON.stringify({
        error: {
          code: 403,
          message: "The request is prohibited due to a violation of provider Terms Of Service.",
        },
      }), {
        status: 403,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({
      data: [{ b64_json: "aGVsbG8=", media_type: "image/png" }],
      usage: { cost: 0.01 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const imageBody = JSON.stringify({
      word: "pour",
      sceneId: "pour-1",
      imagePrompt: "A tipped basin sends one continuous sheet of rain downward.",
    });

    response = await api("/api/generate-image", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: imageBody,
    });
    assert.equal(response.status, 503);
    const restricted = await response.json();
    assert.equal(restricted.error.code, "provider_terms_restricted");
    assert.equal(restricted.error.retryable, false);
    assert.equal(upstreamRequests[0].url, "https://api.aigocode.com/v1/images/generations");
    assert.equal(upstreamRequests[0].headers.get("user-agent"), "SensoryVocabularyLab/2.0");
    assert.equal(upstreamRequests[0].payload.model, "gpt-image-2");
    assert.equal(upstreamRequests[0].payload.size, "1536x1024");
    assert.match(upstreamRequests[0].payload.prompt, /original single-panel absurdist editorial cartoon/i);
    assert.match(upstreamRequests[0].payload.prompt, /do not exaggerate merely to look comic/i);
    assert.match(upstreamRequests[0].payload.prompt, /people are optional/i);
    assert.doesNotMatch(upstreamRequests[0].payload.prompt, /the far side|gary larson/i);

    for (let index = 0; index < 5; index += 1) {
      response = await api("/api/generate-image", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: imageBody,
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).quota.visitorRemaining, 4 - index);
    }

    response = await api("/api/generate-image", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: imageBody,
    });
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "visitor_quota_reached");

    const usage = sqlite.prepare("SELECT count FROM image_usage WHERE scope = 'global'").get();
    assert.equal(Number(usage.count), 5);
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});
