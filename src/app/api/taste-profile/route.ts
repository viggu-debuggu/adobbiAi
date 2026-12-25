import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import {
  getUserTasteProfile,
  resetUserTasteProfile,
} from "@/lib/taste-profile";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const tasteProfile = await getUserTasteProfile(user);
    return apiSuccess({ tasteProfile });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const tasteProfile = await resetUserTasteProfile(user);
    return apiSuccess({ tasteProfile, reset: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
