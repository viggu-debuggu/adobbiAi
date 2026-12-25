import { NextRequest } from "next/server";
import { CompareDishesRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { compareDishesForUser } from "@/lib/dish-comparison";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = CompareDishesRequestSchema.parse(body);
    const comparison = await compareDishesForUser(user, parsed);
    return apiSuccess({ comparison });
  } catch (error) {
    return handleRouteError(error);
  }
}
