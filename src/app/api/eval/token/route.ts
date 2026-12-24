import { NextRequest, NextResponse } from "next/server";
import { EvalTokenRequestSchema } from "@twiggy/shared";
import { createEvalUserAndToken } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = EvalTokenRequestSchema.parse(body);
    const result = await createEvalUserAndToken(parsed);
    return NextResponse.json({ token: result.token }, { status: 200 });
  } catch (error) {
    return handleRouteError(error);
  }
}
