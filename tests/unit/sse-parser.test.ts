import { describe, expect, it } from "vitest";
import { consumeSseResponse, SseStreamParser } from "@/lib/sse-parser";

describe("Phase 5 SSE Stream Parser", () => {
  it("parses chunked SSE frames across arbitrary boundaries including CRLF", async () => {
    const parser = new SseStreamParser();

    const ev1 = parser.pushChunk(
      'event: status\r\ndata: {"type":"status","message":"Searching restaurants..."}\r\n\r\nevent: delta\ndata: {"type":"delta","te'
    );
    expect(ev1).toEqual([
      { type: "status", message: "Searching restaurants..." },
    ]);

    const ev2 = parser.pushChunk(
      'xt":"Found Spice"}\n\nevent: error\ndata: {"type":"error","code":"MODEL_UNAVAILABLE","message":"Missing key"}\n\n'
    );
    expect(ev2).toEqual([
      { type: "delta", text: "Found Spice" },
      { type: "error", code: "MODEL_UNAVAILABLE", message: "Missing key" },
    ]);
  });

  it("consumes ReadableStream HTTP SSE responses end-to-end", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: tool_call\ndata: {"type":"tool_call","tool":"search_restaurants","input":{}}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'event: tool_result\ndata: {"type":"tool_result","tool":"search_restaurants","ok":true,"result":{"count":2}}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'event: done\ndata: {"type":"done","conversationId":"c1","reply":"Ready!","toolTrace":[],"confirmationState":null,"usage":{"model":"gemini-2.5-flash","promptTokens":1,"completionTokens":1,"totalTokens":2,"estimatedCostUsd":0},"latencyMs":12}\n\n'
          )
        );
        controller.close();
      },
    });

    const events: string[] = [];
    await consumeSseResponse(
      new Response(stream, { headers: { "content-type": "text/event-stream" } }),
      (ev) => events.push(ev.type)
    );

    expect(events).toEqual(["tool_call", "tool_result", "done"]);
  });
});
