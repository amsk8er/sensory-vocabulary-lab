import { NextResponse } from "next/server";
import demo from "../../data/demo-wordpack.json";

export function GET() {
  return NextResponse.json(demo);
}
