import { NextResponse } from "next/server";
import { checkSahfeeHealth } from "@/lib/sahfee/serverBridge";

export async function GET() {
  const health = await checkSahfeeHealth();
  return NextResponse.json(health, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
