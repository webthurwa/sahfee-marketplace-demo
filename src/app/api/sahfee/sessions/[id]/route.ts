import { NextRequest, NextResponse } from "next/server";
import { getSahfeeCaptureSession } from "@/lib/sahfee/serverBridge";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const result = await getSahfeeCaptureSession(id);
  if (!result.session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  return NextResponse.json(result, { status: 200 });
}
