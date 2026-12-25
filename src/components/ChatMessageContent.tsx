"use client";

import type { ReactNode } from "react";

function isSafeHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];

    if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const safeUrl = isSafeHref(linkMatch[2]);
        if (safeUrl) {
          tokens.push(
            <a
              key={`${keyPrefix}-a-${idx++}`}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-orange-700 underline decoration-orange-300 hover:text-orange-800"
            >
              {linkMatch[1]}
            </a>
          );
        } else {
          tokens.push(linkMatch[1]);
        }
      } else {
        tokens.push(token);
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(
        <strong
          key={`${keyPrefix}-b-${idx++}`}
          className="font-semibold text-slate-900"
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      tokens.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic text-slate-700">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

export function ChatMessageContent({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);

  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed text-slate-800">
      {lines.map((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={`sp-${index}`} className="h-1" />;
        }

        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          const headingText = headingMatch[2];
          return (
            <div
              key={`h-${index}`}
              className={`font-semibold text-slate-900 ${
                level === 1
                  ? "text-base pt-1"
                  : level === 2
                    ? "text-[14.5px] pt-0.5"
                    : "text-[13.5px]"
              }`}
            >
              {renderInlineFormatting(headingText, `h-${index}`)}
            </div>
          );
        }

        if (line.startsWith("- ") || line.startsWith("* ")) {
          const itemText = line.slice(2);
          return (
            <div key={`li-${index}`} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
              <span className="min-w-0 flex-1">
                {renderInlineFormatting(itemText, `li-${index}`)}
              </span>
            </div>
          );
        }

        const numberedMatch = line.match(/^(\d+\.)\s+(.+)$/);
        if (numberedMatch) {
          return (
            <div key={`ol-${index}`} className="flex items-start gap-2 pl-1">
              <span className="shrink-0 font-semibold text-orange-700 tabular-nums">
                {numberedMatch[1]}
              </span>
              <span className="min-w-0 flex-1">
                {renderInlineFormatting(numberedMatch[2], `ol-${index}`)}
              </span>
            </div>
          );
        }

        return (
          <p key={`p-${index}`} className="break-words">
            {renderInlineFormatting(line, `p-${index}`)}
          </p>
        );
      })}
    </div>
  );
}
