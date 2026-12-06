import { NextRequest, NextResponse } from "next/server";
import { verifySahfeeInput } from "@/lib/sahfee/serverBridge";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body?.imageDataUrl && !body?.pHash && !body?.query) {
      return NextResponse.json(
        { error: "Provide imageDataUrl, pHash, or query." },
        { status: 400 }
      );
    }

    const data = await verifySahfeeInput({
      imageDataUrl: typeof body.imageDataUrl === "string" ? body.imageDataUrl : undefined,
      pHash: typeof body.pHash === "string" ? body.pHash : undefined,
      query: typeof body.query === "string" ? body.query : undefined,
      claimedSeller:
        typeof body.claimedSeller === "string" ? body.claimedSeller : undefined,
      preferPHashFallback: Boolean(body.preferPHashFallback),
    });

    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
