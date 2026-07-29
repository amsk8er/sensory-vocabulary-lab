import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import sceneDirector from "../prompts/scene-director.txt?raw";
import visualStyle from "../prompts/visual-style.txt?raw";
import demoWordpack from "../data/demo-wordpack.json";

interface Env {
  ASSETS: Fetcher;
  OPENROUTER_API_KEY?: string;
  VOCAB_TEXT_MODEL?: string;
  VOCAB_IMAGE_MODEL?: string;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

type JsonObject = Record<string, unknown>;

class ServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: JsonObject = {},
  ) {
    super(message);
  }
}

const MAX_WORDS = 8;
const MAX_WORD_LENGTH = 48;
const DEFAULT_TEXT_MODEL = "qwen/qwen3.7-plus";
const DEFAULT_IMAGE_MODEL = "openai/gpt-image-2";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function readJson(request: Request): Promise<JsonObject> {
  const length = Number(request.headers.get("content-length") || "0");
  if (length > 64 * 1024) throw new ServiceError(413, "invalid_body_size", "请求内容过大。");
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as JsonObject;
  } catch {
    throw new ServiceError(400, "invalid_json", "请求不是有效 JSON。");
  }
}

function cleanWords(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new ServiceError(400, "invalid_words", "words 必须是字符串数组。");
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string") throw new ServiceError(400, "invalid_word", "每个词都必须是字符串。");
    const word = value.trim().replace(/\s+/g, " ");
    if (!word) continue;
    if (word.length > MAX_WORD_LENGTH || !/^[\p{L}\p{N}_'’\- ]+$/u.test(word)) {
      throw new ServiceError(400, "invalid_word", `“${word.slice(0, 24)}”包含不支持的字符。`);
    }
    const key = word.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(word);
    }
  }
  if (!result.length) throw new ServiceError(400, "empty_words", "请至少输入一个单词。");
  if (result.length > MAX_WORDS) throw new ServiceError(400, "too_many_words", `一次最多生成 ${MAX_WORDS} 个词。`);
  return result;
}

function cleanLevel(raw: unknown): string {
  const value = String(raw || "PET").trim().toUpperCase();
  return new Set(["KET", "PET", "FCE", "IELTS", "TOEFL", "GRE"]).has(value) ? value : "自定义";
}

async function loadDemo(_request: Request, _env: Env): Promise<JsonObject> {
  return structuredClone(demoWordpack) as JsonObject;
}

function demoSubset(demo: JsonObject, words: string[], level: string): JsonObject | null {
  const demoWords = Array.isArray(demo.words) ? (demo.words as JsonObject[]) : [];
  const index = new Map(demoWords.map((item) => [String(item.word || "").toLocaleLowerCase(), item]));
  if (words.some((word) => !index.has(word.toLocaleLowerCase()))) return null;
  const picked = words.map((word) => structuredClone(index.get(word.toLocaleLowerCase())!));
  return {
    id: `demo-${picked.map((item) => item.id).join("-")}`,
    title: `${picked.map((item) => item.word).join(", ")}${picked.length > 1 ? "…" : ""}`,
    level,
    date: new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" }).format(new Date()),
    source: "demo",
    words: picked,
  };
}

function plannerSchema(): JsonObject {
  const scene = {
    type: "object",
    properties: {
      captionCn: { type: "string" },
      imagePrompt: { type: "string" },
      usageHookCn: { type: "string" },
    },
    required: ["captionCn", "imagePrompt", "usageHookCn"],
    additionalProperties: false,
  };
  const word = {
    type: "object",
    properties: {
      word: { type: "string" },
      pos: { type: "string" },
      phonetic: { type: "string" },
      coreSenseCn: { type: "string" },
      sensoryPromptCn: { type: "string" },
      feelingChips: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 },
      exampleEn: { type: "string" },
      exampleZh: { type: "string" },
      scenes: { type: "array", items: scene, minItems: 2, maxItems: 2 },
    },
    required: ["word", "pos", "phonetic", "coreSenseCn", "sensoryPromptCn", "feelingChips", "exampleEn", "exampleZh", "scenes"],
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: {
      title: { type: "string" },
      words: { type: "array", items: word, minItems: 1, maxItems: MAX_WORDS },
    },
    required: ["title", "words"],
    additionalProperties: false,
  };
}

function plannerInstructions(level: string): string {
  return `目标学习者级别：${level}。\n\n先为每个词确定该级别最常用的词性、核心释义和具体使用语境；再严格遵循下面的视觉导演规则。不要罗列全部字典义项。必须按用户输入的原始顺序返回，每个词给出两个视觉上完全不同、但语义骨架一致的场景。\n\n${sceneDirector}`;
}

async function openRouter(endpoint: string, payload: JsonObject, env: Env): Promise<JsonObject> {
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new ServiceError(503, "api_key_missing", "当前站点尚未配置实时生成凭证。");
  const response = await fetch(`https://openrouter.ai/api/v1/${endpoint}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      "x-title": "Sensory Vocabulary Lab",
    },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as JsonObject;
  if (!response.ok) {
    const remote = body.error && typeof body.error === "object" ? (body.error as JsonObject) : {};
    throw new ServiceError(response.status === 429 ? 429 : 502, String(remote.code || "upstream_error"), String(remote.message || "生成服务暂时不可用。"));
  }
  return body;
}

function slug(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || crypto.randomUUID().slice(0, 10);
}

function normalizePlan(plan: JsonObject, requested: string[], level: string): JsonObject {
  const words = Array.isArray(plan.words) ? (plan.words as JsonObject[]) : [];
  if (words.length !== requested.length) throw new ServiceError(502, "invalid_model_output", "语义策划返回的单词数量不正确。");
  const byWord = new Map(words.map((item) => [String(item.word || "").toLocaleLowerCase(), item]));
  const normalized = requested.map((requestedWord, position) => {
    const original = byWord.get(requestedWord.toLocaleLowerCase()) || words[position];
    const item = structuredClone(original);
    const scenes = Array.isArray(item.scenes) ? (item.scenes as JsonObject[]).slice(0, 2) : [];
    if (!scenes.length) throw new ServiceError(502, "invalid_model_output", "语义策划缺少可绘制场景。");
    item.word = requestedWord;
    item.id = slug(requestedWord);
    item.scenes = scenes.map((scene, index) => ({ ...scene, id: `${slug(requestedWord)}-${index + 1}`, image: null }));
    return item;
  });
  return {
    id: `generated-${crypto.randomUUID().slice(0, 10)}`,
    title: String(plan.title || requested.join(", ")),
    level,
    date: new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" }).format(new Date()),
    source: "live",
    words: normalized,
  };
}

async function planWordpack(request: Request, env: Env, words: string[], level: string): Promise<JsonObject> {
  const demo = await loadDemo(request, env);
  if (!env.OPENROUTER_API_KEY?.trim()) {
    const subset = demoSubset(demo, words, level);
    if (subset) return subset;
    throw new ServiceError(503, "api_key_missing", "当前是原创样图模式，只能体验 pour、individual、transfer。");
  }
  const payload: JsonObject = {
    model: env.VOCAB_TEXT_MODEL || DEFAULT_TEXT_MODEL,
    messages: [
      { role: "system", content: plannerInstructions(level) },
      { role: "user", content: `Create a word pack for: ${words.join(", ")}` },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "vocabulary_wordpack", strict: true, schema: plannerSchema() },
    },
    max_tokens: 6000,
  };
  const response = await openRouter("chat/completions", payload, env);
  const choices = Array.isArray(response.choices) ? (response.choices as JsonObject[]) : [];
  const message = choices[0]?.message as JsonObject | undefined;
  const content = typeof message?.content === "string" ? message.content : "";
  if (!content) throw new ServiceError(502, "empty_model_output", "语义策划没有返回可读取的结果。");
  let plan: JsonObject;
  try {
    plan = JSON.parse(content) as JsonObject;
  } catch {
    throw new ServiceError(502, "invalid_model_json", "语义策划返回了无效 JSON。");
  }
  return normalizePlan(plan, words, level);
}

function buildImagePrompt(word: string, scenePrompt: string): string {
  if (scenePrompt.length > 1800) throw new ServiceError(400, "prompt_too_long", "画面描述过长。");
  return `${visualStyle}\n\nVocabulary concept (context only; never render this as text): ${word}\nScene to draw:\n${scenePrompt.trim()}`;
}

async function findDemoImage(request: Request, env: Env, word: string, sceneId: string): Promise<string | null> {
  const demo = await loadDemo(request, env);
  const words = Array.isArray(demo.words) ? (demo.words as JsonObject[]) : [];
  for (const item of words) {
    if (String(item.word || "").toLocaleLowerCase() !== word.toLocaleLowerCase()) continue;
    const scenes = Array.isArray(item.scenes) ? (item.scenes as JsonObject[]) : [];
    const scene = scenes.find((candidate) => candidate.id === sceneId);
    return scene && typeof scene.image === "string" ? scene.image : null;
  }
  return null;
}

async function generateImage(request: Request, env: Env, payload: JsonObject): Promise<JsonObject> {
  const word = String(payload.word || "").trim();
  const sceneId = String(payload.sceneId || "").trim();
  const scenePrompt = String(payload.imagePrompt || "").trim();
  if (!word || !sceneId || !scenePrompt) throw new ServiceError(400, "missing_image_fields", "缺少单词或画面描述。");
  if (!env.OPENROUTER_API_KEY?.trim()) {
    const image = await findDemoImage(request, env, word, sceneId);
    if (image) return { image, source: "demo", cached: true };
    throw new ServiceError(503, "api_key_missing", "当前站点尚未配置实时手绘生成。");
  }
  const model = env.VOCAB_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const imagePayload: JsonObject = {
    model,
    prompt: buildImagePrompt(word, scenePrompt),
    aspect_ratio: "3:2",
    n: 1,
  };
  if (model.includes("gemini")) {
    imagePayload.resolution = "1K";
    imagePayload.provider = { only: ["google-vertex/global"], allow_fallbacks: false };
  } else if (model.includes("gpt-image")) {
    imagePayload.quality = "medium";
  }
  const response = await openRouter("images", imagePayload, env);
  const data = Array.isArray(response.data) ? (response.data as JsonObject[]) : [];
  const encoded = typeof data[0]?.b64_json === "string" ? data[0].b64_json : "";
  if (!encoded) throw new ServiceError(502, "empty_image_output", "图片服务没有返回可读取的图像。");
  const mediaType = typeof data[0]?.media_type === "string" ? data[0].media_type : "image/png";
  const usage = response.usage && typeof response.usage === "object" ? (response.usage as JsonObject) : {};
  return {
    image: `data:${mediaType};base64,${encoded}`,
    source: "live",
    cached: false,
    costUsd: typeof usage.cost === "number" ? Math.round(usage.cost * 1_000_000) / 1_000_000 : undefined,
  };
}

async function handleApi(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/api/health") {
    return jsonResponse({
      status: "ok",
      mode: env.OPENROUTER_API_KEY?.trim() ? "live" : "demo",
      provider: "openrouter",
      credentialSource: env.OPENROUTER_API_KEY?.trim() ? "sites-secret" : "missing",
      textModel: env.VOCAB_TEXT_MODEL || DEFAULT_TEXT_MODEL,
      imageModel: env.VOCAB_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
      styleVersion: "sensory-ink-v1",
    });
  }
  if (request.method === "GET" && url.pathname === "/api/demo") {
    return jsonResponse(await loadDemo(request, env));
  }
  if (request.method === "POST" && url.pathname === "/api/plan") {
    const body = await readJson(request);
    const words = cleanWords(body.words);
    const level = cleanLevel(body.level);
    return jsonResponse({ pack: await planWordpack(request, env, words, level) });
  }
  if (request.method === "POST" && url.pathname === "/api/generate-image") {
    return jsonResponse(await generateImage(request, env, await readJson(request)));
  }
  return url.pathname.startsWith("/api/") ? jsonResponse({ error: { code: "not_found", message: "没有这个 API。" } }, 404) : null;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env | undefined, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const runtimeEnv = env || ({} as Env);

    try {
      const apiResponse = await handleApi(request, runtimeEnv);
      if (apiResponse) return apiResponse;
    } catch (error) {
      if (error instanceof ServiceError) {
        return jsonResponse({ error: { code: error.code, message: error.message, ...error.details } }, error.status);
      }
      console.error("[vocabulary-api]", error instanceof Error ? error.stack || error.message : String(error));
      return jsonResponse({ error: { code: "internal_error", message: "服务器遇到意外错误。" } }, 500);
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => runtimeEnv.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await runtimeEnv.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, runtimeEnv, ctx);
  },
};

export default worker;
