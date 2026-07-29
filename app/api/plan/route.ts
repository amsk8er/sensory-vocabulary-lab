import { NextResponse } from "next/server";
import demo from "../../data/demo-wordpack.json";

const MAX_WORDS = 8;
const MAX_WORD_LENGTH = 48;
const supportedLevels = new Set(["KET", "PET", "FCE", "IELTS", "TOEFL", "GRE", "自定义"]);
const supportedWord = /^[\p{L}\p{N}_'’\- ]+$/u;

type DemoWord = (typeof demo.words)[number];

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return error(400, "invalid_json", "请求不是有效 JSON。");
  }

  const rawWords = Array.isArray((payload as { words?: unknown })?.words)
    ? (payload as { words: unknown[] }).words
    : null;
  if (!rawWords) return error(400, "invalid_words", "words 必须是字符串数组。");

  const words: string[] = [];
  const seen = new Set<string>();
  for (const value of rawWords) {
    if (typeof value !== "string") return error(400, "invalid_word", "每个词都必须是字符串。");
    const word = value.trim().replace(/\s+/g, " ");
    if (!word) continue;
    if (word.length > MAX_WORD_LENGTH || !supportedWord.test(word)) {
      return error(400, "invalid_word", `“${word.slice(0, 24)}”包含不支持的字符，或长度超过 ${MAX_WORD_LENGTH}。`);
    }
    const key = word.toLocaleLowerCase("en");
    if (!seen.has(key)) {
      seen.add(key);
      words.push(word);
    }
  }

  if (!words.length) return error(400, "empty_words", "请至少输入一个单词。");
  if (words.length > MAX_WORDS) return error(400, "too_many_words", `一次最多生成 ${MAX_WORDS} 个词。`);

  const levelRaw = String((payload as { level?: unknown }).level ?? "PET").trim().toUpperCase();
  const level = supportedLevels.has(levelRaw) ? levelRaw : "自定义";
  const byWord = new Map<string, DemoWord>(
    demo.words.map((item) => [item.word.toLocaleLowerCase("en"), item]),
  );
  const picked = words.map((word) => byWord.get(word.toLocaleLowerCase("en")));

  if (picked.some((word) => !word)) {
    return error(
      503,
      "api_key_missing",
      "当前是原创样图模式。可直接体验 pour、individual、transfer；生成新词功能尚未启用。",
    );
  }

  const selected = picked as DemoWord[];
  const pack = {
    id: `demo-${selected.map((item) => item.id).join("-")}`,
    title: `${selected.map((item) => item.word).join(", ")}${selected.length > 1 ? "…" : ""}`,
    level,
    date: new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date()).replaceAll("/", "/"),
    source: "demo",
    words: JSON.parse(JSON.stringify(selected)),
  };

  return NextResponse.json({ pack });
}
