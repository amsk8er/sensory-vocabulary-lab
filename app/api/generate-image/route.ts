import { NextResponse } from "next/server";
import demo from "../../data/demo-wordpack.json";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let payload: { word?: unknown; sceneId?: unknown };
  try {
    payload = await request.json();
  } catch {
    return error(400, "invalid_json", "请求不是有效 JSON。");
  }

  const word = String(payload.word ?? "").trim();
  const sceneId = String(payload.sceneId ?? "").trim();
  if (!word || !sceneId) return error(400, "missing_image_fields", "缺少单词或画面描述。");

  const item = demo.words.find((entry) => entry.word.toLocaleLowerCase("en") === word.toLocaleLowerCase("en"));
  const scene = item?.scenes.find((entry) => entry.id === sceneId);
  if (scene?.image) {
    return NextResponse.json({ image: scene.image, source: "demo", cached: true });
  }

  return error(503, "api_key_missing", "当前线上版本为原创样图模式，暂不支持重新构图。");
}
