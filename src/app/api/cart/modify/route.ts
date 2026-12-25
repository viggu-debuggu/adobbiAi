import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  confirmCartModificationForUser,
  previewCartModificationForUser,
} from "@/lib/cart-modification";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = (await request.json()) as { action?: string };

    if (body?.action === "confirm") {
      const result = await confirmCartModificationForUser(user, body);
      return apiSuccess(result);
    }

    const preview = await previewCartModificationForUser(user, {
      ...body,
      action: "preview",
    });
    return apiSuccess({ preview });
  } catch (error) {
    return handleRouteError(error);
  }
}
