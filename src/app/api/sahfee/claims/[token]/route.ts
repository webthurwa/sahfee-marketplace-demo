import { NextRequest, NextResponse } from "next/server";
import {
  cancelSahfeeTransfer,
  redeemSahfeeClaim,
} from "@/lib/sahfee/serverBridge";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const body = await req.json().catch(() => ({}));
    const buyerLabel =
      typeof body?.buyerLabel === "string" && body.buyerLabel.trim()
        ? body.buyerLabel.trim()
        : "@verified_buyer";
    const deliveryPin =
      typeof body?.deliveryPin === "string" ? body.deliveryPin : undefined;
    const result = await redeemSahfeeClaim(token, buyerLabel, deliveryPin);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to redeem transfer claim";
    const status = message.includes("PIN") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const body = await req.json().catch(() => ({}));
    const proofId = typeof body?.proofId === "string" ? body.proofId : "";
    if (!proofId) {
      return NextResponse.json(
        { error: "Missing proofId to cancel pending delivery." },
        { status: 400 }
      );
    }
    const result = await cancelSahfeeTransfer(proofId, token);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to cancel pending delivery";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
