import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { deleteManualMealLog } from "@/lib/daily-nutrition";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const result = await deleteManualMealLog(user.id, id);
    return apiSuccess(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
