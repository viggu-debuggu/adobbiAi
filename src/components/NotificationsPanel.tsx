"use client";

import type { UiNotificationItem } from "@/lib/frontend-api";

interface NotificationsPanelProps {
  notifications: UiNotificationItem[];
  unreadCount: number;
  busy?: boolean;
  onMarkRead: (ids: string[]) => void;
  onMarkAllRead: () => void;
  onClose: () => void;
}

export function NotificationsPanel({
  notifications,
  unreadCount,
  busy = false,
  onMarkRead,
  onMarkAllRead,
  onClose,
}: NotificationsPanelProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Order Notifications"
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Notifications ({unreadCount} unread)
            </h2>
            <p className="text-xs text-slate-500">
              Live group order updates and status notifications
            </p>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={onMarkAllRead}
                className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
          {notifications.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500">
              No order notifications yet. Group order status changes appear here
              automatically.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-xl border p-3.5 transition ${
                  n.isRead
                    ? "border-slate-200 bg-white"
                    : "border-orange-300 bg-orange-50/50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {n.title}
                      </span>
                      {!n.isRead && (
                        <span className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          New
                        </span>
                      )}
                      {n.orderStatus && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {n.orderStatus.replace(/_/g, " ")}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-700">{n.message}</p>
                    <div className="text-[10px] text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onMarkRead([n.id])}
                      className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
