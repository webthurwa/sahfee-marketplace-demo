import { NextRequest, NextResponse } from "next/server";
import { getSahfeeProof, reportSahfeeStolen } from "@/lib/sahfee/serverBridge";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const data = await getSahfeeProof(id);
  if (!data.proof) {
    return NextResponse.json({ error: "Proof not found" }, { status: 404 });
  }
  return NextResponse.json(data, { status: 200 });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    if (body?.action !== "report_stolen") {
      return NextResponse.json(
        { error: "Unsupported action. Expected report_stolen." },
        { status: 400 }
      );
    }
    const result = await reportSahfeeStolen(id);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to flag stolen";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
