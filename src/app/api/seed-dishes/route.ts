import { NextResponse } from "next/server";
import { ensureAllDishesInEveryCityAndNutrition } from "@/lib/city-dish-coverage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handleSeedAllCities() {
  try {
    const summary = await ensureAllDishesInEveryCityAndNutrition();
    return NextResponse.json({
      ok: true,
      ...summary,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function GET() {
  return handleSeedAllCities();
}

export async function POST() {
  return handleSeedAllCities();
}
