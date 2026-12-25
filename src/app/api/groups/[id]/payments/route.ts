import { NextRequest } from "next/server";
import { GroupDemoPaymentRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { recordGroupParticipantDemoPayment } from "@/lib/group-payments";
import { apiSuccess } from "@/lib/http";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = GroupDemoPaymentRequestSchema.parse(body);
    const result = await recordGroupParticipantDemoPayment(id, user, parsed);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
