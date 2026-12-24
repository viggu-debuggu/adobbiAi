import { NextRequest } from "next/server";
import { UpdateProfileRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { updateUserProfile } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function PUT(request: NextRequest) {
  try {
    const authUser = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = UpdateProfileRequestSchema.parse(body);
    const updatedUser = await updateUserProfile(authUser.id, parsed);
    return apiSuccess({ user: updatedUser }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
