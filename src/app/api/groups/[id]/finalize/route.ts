import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { finalizeGroupOrderToOrganizerCart } from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const finalized = await finalizeGroupOrderToOrganizerCart(id, user);
    return apiSuccess(finalized);
  } catch (error) {
    return handleRouteError(error);
  }
}
