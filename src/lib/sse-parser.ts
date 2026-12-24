import type { AgentStreamEvent } from "@/agent/types";

export class SseStreamParser {
  private buffer = "";

  pushChunk(chunkText: string): AgentStreamEvent[] {
    this.buffer += chunkText.replace(/\r\n/g, "\n");
    const events: AgentStreamEvent[] = [];

    let boundary = this.buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const rawFrame = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const parsed = this.parseFrame(rawFrame);
      if (parsed) events.push(parsed);
      boundary = this.buffer.indexOf("\n\n");
    }

    return events;
  }

  flush(): AgentStreamEvent[] {
    if (!this.buffer.trim()) {
      this.buffer = "";
      return [];
    }
    const parsed = this.parseFrame(this.buffer);
    this.buffer = "";
    return parsed ? [parsed] : [];
  }

  private parseFrame(rawFrame: string): AgentStreamEvent | null {
    const lines = rawFrame.split("\n");
    let eventName = "";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const rawJson = dataLines.join("\n");
    try {
      const payload = JSON.parse(rawJson) as Record<string, unknown>;
      if (!payload.type && eventName) {
        payload.type = eventName;
      }
      return payload as unknown as AgentStreamEvent;
    } catch {
      return {
        type: "error",
        code: "SSE_PARSE_ERROR",
        message: "Received malformed event payload from server.",
      };
    }
  }
}

export async function consumeSseResponse(
  response: Response,
  onEvent: (event: AgentStreamEvent) => void
): Promise<void> {
  if (!response.body) {
    throw new Error("Streaming response body is empty.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseStreamParser();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    for (const ev of parser.pushChunk(text)) {
      onEvent(ev);
    }
  }

  const tail = decoder.decode();
  if (tail) {
    for (const ev of parser.pushChunk(tail)) {
      onEvent(ev);
    }
  }
  for (const ev of parser.flush()) {
    onEvent(ev);
  }
}
