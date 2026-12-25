import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { listUserNotifications } from "@/lib/notifications";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const data = await listUserNotifications(user.id);
    return apiSuccess(data);
  } catch (error) {
    return handleRouteError(error);
  }
}
