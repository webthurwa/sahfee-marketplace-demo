import { NextRequest, NextResponse } from "next/server";
import { createSahfeeTransfer } from "@/lib/sahfee/serverBridge";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const result = await createSahfeeTransfer(id, {
      ttlHours: typeof body?.ttlHours === "number" ? body.ttlHours : undefined,
      mode: body?.mode === "delivery" ? "delivery" : "in_person",
      requirePin:
        typeof body?.requirePin === "boolean" ? body.requirePin : undefined,
      carrierName:
        typeof body?.carrierName === "string" ? body.carrierName : undefined,
      trackingRef:
        typeof body?.trackingRef === "string" ? body.trackingRef : undefined,
      buyerHint:
        typeof body?.buyerHint === "string" ? body.buyerHint : undefined,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create transfer link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
