import { NextRequest, NextResponse } from "next/server";
import { createSahfeeProof, listSahfeeProofs } from "@/lib/sahfee/serverBridge";

export async function GET(req: NextRequest) {
  const limit = Number(new URL(req.url).searchParams.get("limit") || 30);
  const data = await listSahfeeProofs(Math.min(100, Math.max(1, limit)));
  return NextResponse.json(data, { status: 200 });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body?.imageDataUrl || typeof body.imageDataUrl !== "string") {
      return NextResponse.json(
        { error: "Missing required imageDataUrl" },
        { status: 400 }
      );
    }

    const result = await createSahfeeProof({
      itemTitle: typeof body.itemTitle === "string" ? body.itemTitle : "Verified Item",
      imageDataUrl: body.imageDataUrl,
      pHashHex: typeof body.pHashHex === "string" ? body.pHashHex : undefined,
      ownerLabel: typeof body.ownerLabel === "string" ? body.ownerLabel : undefined,
      privacyMode: "hash_only",
      liveness: body.liveness,
    });

    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create proof";
    const status = message.includes("Duplicate") ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
