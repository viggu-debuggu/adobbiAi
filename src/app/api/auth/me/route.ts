import { NextRequest } from "next/server";
import { formatUserResponse, requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    return apiSuccess({ user: formatUserResponse(user) }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
