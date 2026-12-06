import { NextResponse } from "next/server";
import { fetchSahfeePublicKeys } from "@/lib/sahfee/serverBridge";

export async function GET() {
  const data = await fetchSahfeePublicKeys();
  return NextResponse.json(data, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
