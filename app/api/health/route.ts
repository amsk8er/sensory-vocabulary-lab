import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json({
    status: "ok",
    mode: "demo",
    textModel: "gpt-5.6-terra",
    imageModel: "gpt-image-2",
    styleVersion: "sensory-ink-v1",
  });
}
