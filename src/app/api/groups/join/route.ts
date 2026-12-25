import { NextRequest } from "next/server";
import { JoinGroupOrderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  joinGroupOrder,
  previewGroupInviteForUser,
} from "@/lib/bill-splitter";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    await requireAuthenticatedUser(request);
    const inviteCode = request.nextUrl.searchParams.get("inviteCode")?.trim();
    const groupId = request.nextUrl.searchParams.get("groupId")?.trim();
    if (!inviteCode && !groupId) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "inviteCode or groupId query parameter is required",
        400
      );
    }
    const invite = await previewGroupInviteForUser(inviteCode, groupId);
    return apiSuccess({ invite });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = JoinGroupOrderRequestSchema.parse(body);
    const group = await joinGroupOrder(user, parsed);
    return apiSuccess({ group }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
