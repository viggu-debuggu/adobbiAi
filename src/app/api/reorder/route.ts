import { NextRequest } from "next/server";
import { SmartReorderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import {
  executeSmartReorder,
  getSmartReorderOverview,
} from "@/lib/smart-reorder";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const overview = await getSmartReorderOverview(user);
    return apiSuccess({ reorder: overview });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = SmartReorderRequestSchema.parse(body);
    const result = await executeSmartReorder(user, parsed);
    return apiSuccess({ result });
  } catch (error) {
    return handleRouteError(error);
  }
}
