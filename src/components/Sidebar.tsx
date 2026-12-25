"use client";

import type { UiConversationSummary, UiUser } from "@/lib/frontend-api";

interface SidebarProps {
  user: UiUser;
  conversations: UiConversationSummary[];
  activeConversationId: string | null;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenProfile: () => void;
  onLogout: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  user,
  conversations,
  activeConversationId,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onOpenProfile,
  onLogout,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const renderContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 text-xs font-bold text-white shadow-2xs">
            TG
          </div>
          <div>
            <div className="font-display text-[15px] font-semibold tracking-tight text-slate-900">
              Twiggy Genie
            </div>
            <div className="text-[11px] text-slate-500">AI Food Ordering</div>
          </div>
        </div>
        {isMobile && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Close
          </button>
        )}
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile?.();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          <span>+</span>
          <span>New chat</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="px-1.5 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Conversations
        </div>

        {conversations.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
            No previous conversations yet.
          </p>
        ) : (
          <ul className="space-y-1">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              return (
                <li
                  key={conv.id}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition ${
                    isActive
                      ? "bg-orange-50 text-orange-900 ring-1 ring-orange-200"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onCloseMobile?.();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">
                      {conv.title || "Untitled order chat"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {conv.messageCount} message
                      {conv.messageCount === 1 ? "" : "s"}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label={`Delete conversation ${conv.title || conv.id}`}
                    className="ml-2 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    Delete
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900">
                {user.fullName || user.email}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                {user.city} · {user.diet}
                {user.allergens.length > 0
                  ? ` · no ${user.allergens.join(", ")}`
                  : ""}
              </div>
            </div>
          </div>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Profile
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-72 shrink-0 border-r border-slate-200 lg:block">
        {renderContent(false)}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversation navigation drawer"
        >
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-72 border-r border-slate-200 shadow-xl">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
