import { NextRequest } from "next/server";
import { getOptionalAuthenticatedUser } from "@/lib/auth";
import { getRestaurantById } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const authUser = await getOptionalAuthenticatedUser(request);
    const restaurant = await getRestaurantById(id, authUser);
    return apiSuccess({ restaurant });
  } catch (error) {
    return handleRouteError(error);
  }
}
