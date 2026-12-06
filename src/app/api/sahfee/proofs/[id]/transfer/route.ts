import { NextRequest, NextResponse } from "next/server";
import { createSahfeeTransfer } from "@/lib/sahfee/serverBridge";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const ttlHours = typeof body?.ttlHours === "number" ? body.ttlHours : 48;
    const result = await createSahfeeTransfer(id, ttlHours);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create transfer link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
