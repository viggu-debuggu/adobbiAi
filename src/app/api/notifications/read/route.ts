import { NextRequest } from "next/server";
import { MarkNotificationsReadSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { markUserNotificationsRead } from "@/lib/notifications";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const rawBody = await request.text();
    const parsed =
      rawBody.trim().length > 0
        ? MarkNotificationsReadSchema.parse(JSON.parse(rawBody))
        : { markAll: true };
    const result = await markUserNotificationsRead(user.id, parsed);
    return apiSuccess(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
