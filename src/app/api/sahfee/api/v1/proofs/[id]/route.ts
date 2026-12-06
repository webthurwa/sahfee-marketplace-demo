import { NextRequest, NextResponse } from "next/server";
import { getSahfeeProof } from "@/lib/sahfee/serverBridge";

/**
 * Widget-compatible proxy path so <sahfee-badge api-base="/api/sahfee" proof-id="...">
 * works identically whether upstream app.sahfee.tech is live or in local fallback mode.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { proof } = await getSahfeeProof(id);
  if (!proof) {
    return NextResponse.json(
      { error: "Proof not found" },
      { status: 404, headers: { "Access-Control-Allow-Origin": "*" } }
    );
  }
  return NextResponse.json(
    { proof },
    {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    }
  );
}
