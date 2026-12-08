import { NextResponse } from "next/server";
import { creem } from "@/lib/creem";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!process.env.CREEM_API_KEY) {
    return NextResponse.json(
      { error: "CREEM_API_KEY is not configured", items: [] },
      { status: 500 },
    );
  }

  try {
    const data = await creem.products.list({ limit: 100 });
    const items = [...(data?.items || [])];
    return NextResponse.json({ ...data, items });
  } catch (error) {
    console.error("Failed to fetch products from Creem API:", error);
    return NextResponse.json(
      { error: "Failed to fetch products from Creem API", items: [] },
      { status: 500 },
    );
  }
}
