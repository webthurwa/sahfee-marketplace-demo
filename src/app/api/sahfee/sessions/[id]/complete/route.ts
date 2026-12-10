import { NextRequest, NextResponse } from "next/server";
import { completeSahfeeCaptureSession } from "@/lib/sahfee/serverBridge";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (!body?.anchor?.imageDataUrl) {
      return NextResponse.json(
        { error: "Missing anchor.imageDataUrl" },
        { status: 400 }
      );
    }
    const result = await completeSahfeeCaptureSession(id, {
      anchor: body.anchor,
      ownerLabel: body.ownerLabel,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not complete QR handoff session" },
      { status: 400 }
    );
  }
}
