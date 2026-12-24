import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    const [restaurants, dishes] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
    ]);
    return NextResponse.json({
      ok: true,
      database: "connected",
      restaurants,
      dishes,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        database: "error",
        error: error instanceof Error ? error.message : "Unknown database error",
      },
      { status: 500 }
    );
  }
}
