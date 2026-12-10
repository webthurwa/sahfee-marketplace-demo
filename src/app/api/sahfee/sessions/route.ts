import { NextRequest, NextResponse } from "next/server";
import { createSahfeeCaptureSession } from "@/lib/sahfee/serverBridge";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await createSahfeeCaptureSession({
      itemTitle: body.itemTitle || "Verified Item",
      ownerLabel: body.ownerLabel || "@alex_gear",
      marketplaceName: body.marketplaceName || "Kova",
      ttlMinutes: body.ttlMinutes,
      pendingPhotos: Array.isArray(body.pendingPhotos) ? body.pendingPhotos : [],
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not start QR handoff session" },
      { status: 400 }
    );
  }
}
