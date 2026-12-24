import { NextRequest } from "next/server";
import { PreviewOrderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { previewOrderForUser } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const rawBody = await request.text();
    const parsed =
      rawBody.trim().length > 0
        ? PreviewOrderRequestSchema.parse(JSON.parse(rawBody))
        : {};
    const preview = await previewOrderForUser(user, parsed.deliveryAddress);
    return apiSuccess({ preview }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
