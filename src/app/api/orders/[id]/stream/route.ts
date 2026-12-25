import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { getAuthorizedOrderTrackingSnapshot } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { subscribeOrderStatusEvents } from "@/lib/order-events";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const initial = await getAuthorizedOrderTrackingSnapshot(user.id, id);

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let lastVersion = `${initial.status}:${initial.statusHistory.length}:${initial.updatedAt}`;

        const push = (eventName: string, payload: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(
                `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
              )
            );
          } catch {
            closed = true;
          }
        };

        push("order_status", initial);

        const pushLatestFromDb = async () => {
          if (closed) return;
          try {
            const fresh = await getAuthorizedOrderTrackingSnapshot(user.id, initial.id);
            const version = `${fresh.status}:${fresh.statusHistory.length}:${fresh.updatedAt}`;
            if (version !== lastVersion) {
              lastVersion = version;
              push("order_status", fresh);
            }
          } catch {
            // Stop silently on disconnect/deleted row
          }
        };

        const unsubscribe = subscribeOrderStatusEvents((evt) => {
          if (evt.orderId === initial.id) {
            void pushLatestFromDb();
          }
        });

        const pollTimer = setInterval(() => {
          void pushLatestFromDb();
        }, 2500);

        const pingTimer = setInterval(() => {
          push("ping", { ts: Date.now() });
        }, 15000);

        const cleanup = () => {
          if (closed) return;
          closed = true;
          unsubscribe();
          clearInterval(pollTimer);
          clearInterval(pingTimer);
          try {
            controller.close();
          } catch {
            // Already closed
          }
        };

        request.signal.addEventListener("abort", cleanup);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
