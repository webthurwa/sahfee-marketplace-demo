import { NextRequest, NextResponse } from "next/server";
import { redeemSahfeeClaim } from "@/lib/sahfee/serverBridge";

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
    const result = await redeemSahfeeClaim(token, buyerLabel);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to redeem transfer claim";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
