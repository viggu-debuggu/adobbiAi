"use client";

import type { ToolActivityItem } from "@/lib/frontend-api";

interface ToolActivityTimelineProps {
  items: ToolActivityItem[];
  statusText?: string | null;
}

export function ToolActivityTimeline({
  items,
  statusText,
}: ToolActivityTimelineProps) {
  if (items.length === 0 && !statusText) return null;

  return (
    <div
      className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5"
      aria-label="Agent tool activity"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Genie Activity
        </span>
        {statusText && (
          <span className="text-[11px] font-medium text-orange-700">
            {statusText}
          </span>
        )}
      </div>

      {items.length > 0 && (
        <ol className="space-y-1.5">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-xs">
              <span
                aria-hidden="true"
                className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${
                  item.status === "running"
                    ? "animate-pulse bg-orange-500"
                    : item.status === "success"
                      ? "bg-emerald-500"
                      : "bg-rose-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-slate-800">{item.label}</span>
                {item.status === "running" && (
                  <span className="ml-1.5 text-slate-500">In progress...</span>
                )}
                {item.status === "success" && item.summary && (
                  <span className="ml-1.5 text-slate-600">— {item.summary}</span>
                )}
                {item.status === "error" && (
                  <span className="ml-1.5 text-rose-700">
                    — Failed: {item.errorMessage || item.summary || "Blocked"}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
