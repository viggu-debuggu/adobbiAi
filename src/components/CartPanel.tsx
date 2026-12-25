"use client";

import { useState } from "react";
import type { PreviewState } from "@/agent/types";
import {
  downloadOrderReceiptPdf,
  type UiCart,
  type UiOrder,
  type UiOrderPreview,
} from "@/lib/frontend-api";
import { DishThumbnail } from "./DishThumbnail";
import { DishNutritionDetails, NutritionDashboard } from "./NutritionDashboard";

interface CartPanelProps {
  cart: UiCart | null;
  preview: UiOrderPreview | null;
  chatPreviewState: PreviewState | null;
  latestOrder: UiOrder | null;
  orders?: UiOrder[];
  busyItemId: string | null;
  cancellingOrderId?: string | null;
  previewLoading: boolean;
  cartError: string | null;
  onUpdateQuantity: (itemId: string, quantity: number) => void;
  onRemoveItem: (itemId: string) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onOpenOrderTracker?: (order: UiOrder) => void;
  onCancelOrder?: (orderId: string) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function CartPanel({
  cart,
  preview,
  chatPreviewState,
  latestOrder,
  orders = [],
  busyItemId,
  cancellingOrderId = null,
  previewLoading,
  cartError,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onPreviewOrder,
  onOpenOrderTracker,
  onCancelOrder,
  mobileOpen = false,
  onCloseMobile,
}: CartPanelProps) {
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(
    null
  );
  const [expandedNutritionItemId, setExpandedNutritionItemId] = useState<
    string | null
  >(null);
  const hasItems = Boolean(cart && cart.items.length > 0);
  const effectiveTotal = preview?.total ?? cart?.total ?? 0;
  const requiresHighValueDoubleCheck =
    effectiveTotal > 2000 ||
    Boolean(preview?.requiresDoubleCheck) ||
    Boolean(chatPreviewState?.requiresDoubleCheck);

  const displayedOrders =
    orders.length > 0 ? orders.slice(0, 3) : latestOrder ? [latestOrder] : [];

  const confirmationStatus = (() => {
    if (chatPreviewState) {
      if (
        chatPreviewState.requiresDoubleCheck &&
        !chatPreviewState.highValueConfirmed
      ) {
        return "Awaiting extra confirmation (> ₹2,000) in chat";
      }
      return "Awaiting explicit confirmation in chat";
    }
    if (preview) {
      return preview.requiresDoubleCheck
        ? "Preview ready — extra confirmation (> ₹2,000) required in chat"
        : "Preview ready — confirm in chat to place order";
    }
    return hasItems ? "Not yet previewed" : "No active order preview";
  })();

  const renderPanelBody = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div>
          <h2 className="font-display text-[15px] font-semibold text-slate-900">
            Your Cart
          </h2>
          <p className="text-[11px] text-slate-500">
            Live backend totals &amp; ETA
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasItems && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-xs font-medium text-slate-500 hover:text-rose-600"
            >
              Clear
            </button>
          )}
          {isMobile && onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close cart drawer"
              className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Close
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {cartError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {cartError}
          </div>
        )}

        {!hasItems ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center">
            <div className="text-sm font-medium text-slate-700">
              Cart is empty
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Ask Genie to search restaurants or add safe dishes matching your
              diet and allergens.
            </p>
          </div>
        ) : (
          <>
            {cart?.restaurant && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    {cart.restaurant.name}
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      cart.restaurant.isOpen
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {cart.restaurant.isOpen ? "Open" : "Closed"}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {cart.restaurant.city} · {cart.restaurant.cuisine}
                  {cart.etaMinutes != null
                    ? ` · ETA ~${cart.etaMinutes} min`
                    : ""}
                </div>
              </div>
            )}

            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {cart?.items.map((item) => {
                const isBusy = busyItemId === item.id;
                return (
                  <li key={item.id} className="p-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <DishThumbnail
                        name={item.name}
                        imageUrl={item.imageUrl}
                        cuisine={cart.restaurant?.cuisine}
                        vegType={item.vegType}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900">
                          {item.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                          <span>₹{item.unitPrice} each</span>
                          <span>· {item.vegType}</span>
                          {item.jainFriendly && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              Jain
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-xs font-semibold text-slate-900 tabular-nums">
                        ₹{item.lineTotal}
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between pl-[4.125rem]">
                      <div className="inline-flex items-center rounded-lg border border-slate-200">
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() =>
                            onUpdateQuantity(item.id, item.quantity - 1)
                          }
                          className="px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          −
                        </button>
                        <span className="px-2.5 text-xs font-medium text-slate-900 tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() =>
                            onUpdateQuantity(item.id, item.quantity + 1)
                          }
                          className="px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          +
                        </button>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedNutritionItemId((prev) =>
                              prev === item.id ? null : item.id
                            )
                          }
                          className="text-[11px] font-medium text-orange-700 hover:underline"
                        >
                          {expandedNutritionItemId === item.id
                            ? "Hide nutrition"
                            : item.nutrition?.available &&
                                item.nutrition.calories != null
                              ? `${item.nutrition.calories} kcal · Details`
                              : "Nutrition info"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRemoveItem(item.id)}
                          className="text-[11px] font-medium text-slate-400 hover:text-rose-600 disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    {expandedNutritionItemId === item.id && (
                      <div className="mt-2.5 pl-[4.125rem]">
                        <DishNutritionDetails
                          nutrition={item.nutrition}
                          quantity={item.quantity}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>₹{cart?.subtotal ?? 0}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Taxes (GST 5%)</span>
                <span>₹{cart?.taxes ?? 0}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery fee</span>
                <span>
                  {cart?.deliveryFee === 0 ? "Free" : `₹${cart?.deliveryFee ?? 0}`}
                </span>
              </div>
              {(cart?.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Group discount</span>
                  <span>−₹{cart?.discountAmount ?? 0}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                <span>Total</span>
                <span>₹{cart?.total ?? 0}</span>
              </div>
            </div>

            <NutritionDashboard
              title="Cart Nutrition Summary"
              summary={cart?.nutritionSummary}
              compact
            />

            {requiresHighValueDoubleCheck && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="font-semibold">
                  High-value confirmation (&gt; ₹2,000)
                </div>
                <p className="mt-0.5 text-[11px] text-amber-800">
                  Orders above ₹2,000 require an additional confirmation step in
                  chat before placement.
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={previewLoading}
              onClick={onPreviewOrder}
              className="w-full rounded-lg border border-orange-600 bg-orange-50 py-2 text-xs font-semibold text-orange-700 transition hover:bg-orange-100 disabled:opacity-60"
            >
              {previewLoading ? "Generating preview..." : "Preview order"}
            </button>

            {preview && (
              <div
                className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xs space-y-2"
                aria-label="Order preview summary"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    Order Preview
                  </span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700 tabular-nums">
                    ~{preview.etaMinutes} min ETA
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {preview.restaurant.name} · {preview.deliveryAddress}
                </div>
                <ul className="space-y-1.5 border-y border-slate-100 py-2 text-[11px] text-slate-700">
                  {preview.items.map((item) => (
                    <li
                      key={item.dishId}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <DishThumbnail
                          name={item.name}
                          size="sm"
                        />
                        <span className="truncate">
                          {item.quantity}× {item.name}
                        </span>
                      </div>
                      <span className="shrink-0 font-medium tabular-nums">
                        ₹{item.lineTotal}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="space-y-1 text-[11px] text-slate-600 tabular-nums">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{preview.subtotal}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tax</span>
                    <span>₹{preview.taxes}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery fee</span>
                    <span>
                      {preview.deliveryFee === 0
                        ? "Free"
                        : `₹${preview.deliveryFee}`}
                    </span>
                  </div>
                  {(preview.discountAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Group discount</span>
                      <span>−₹{preview.discountAmount ?? 0}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 text-xs font-semibold text-slate-900">
                    <span>Preview Total</span>
                    <span>₹{preview.total}</span>
                  </div>
                </div>
                {preview.budgetWarning && (
                  <p className="rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    {preview.budgetWarning}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Current Checkout Status
          </div>
          <div className="mt-1 font-medium text-slate-800">
            {confirmationStatus}
          </div>
          {hasItems && effectiveTotal > 0 && (
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              Active cart total: ₹{effectiveTotal}
            </div>
          )}
        </div>

        {displayedOrders.length > 0 && (
          <div
            className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-2.5"
            aria-label="Placed orders history"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Placed Orders ({displayedOrders.length})
            </div>

            {displayedOrders.map((ord) => {
              const canCancel =
                ord.status === "PLACED" ||
                ord.status === "CONFIRMED" ||
                ord.status === "ACCEPTED";
              const isCancelling = cancellingOrderId === ord.id;
              const isConfirming = confirmCancelOrderId === ord.id;
              const badgeCls =
                ord.status === "CANCELLED"
                  ? "bg-rose-50 text-rose-700"
                  : ord.status === "DELIVERED"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-orange-50 text-orange-700";

              return (
                <div
                  key={ord.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-[11px] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {ord.orderNumber}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}
                    >
                      {ord.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="text-slate-600 tabular-nums">
                    {ord.restaurant.name} · ₹{ord.total} · ~{ord.etaMinutes} min
                  </div>

                  {ord.items && ord.items.length > 0 && (
                    <div className="flex items-center gap-2.5 rounded-lg border border-slate-200/70 bg-white p-2">
                      <DishThumbnail
                        name={ord.items[0].name}
                        imageUrl={ord.items[0].imageUrl}
                        cuisine={ord.restaurant.cuisine}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 text-[11px] text-slate-700">
                        <div className="truncate font-medium">
                          {ord.items[0].quantity}× {ord.items[0].name}
                        </div>
                        {ord.items.length > 1 && (
                          <div className="text-[10px] text-slate-500">
                            +{ord.items.length - 1} more item(s)
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {isConfirming && canCancel ? (
                    <div
                      role="alertdialog"
                      aria-label={`Confirm cancellation of ${ord.orderNumber}`}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] space-y-2"
                    >
                      <p className="font-medium text-rose-900">
                        Cancel {ord.orderNumber}? This cannot be reversed.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isCancelling}
                          onClick={() => setConfirmCancelOrderId(null)}
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          disabled={isCancelling}
                          onClick={() => {
                            setConfirmCancelOrderId(null);
                            onCancelOrder?.(ord.id);
                          }}
                          className="flex-1 rounded bg-rose-600 px-2 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isCancelling ? "Cancelling..." : "Confirm Cancel"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {onOpenOrderTracker && (
                        <button
                          type="button"
                          onClick={() => onOpenOrderTracker(ord)}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:border-orange-300 hover:bg-orange-50/60"
                        >
                          Track &amp; Map
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void downloadOrderReceiptPdf(ord.id, ord.orderNumber)
                        }
                        aria-label={`Download receipt for ${ord.orderNumber}`}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                      >
                        Receipt
                      </button>
                      {canCancel && onCancelOrder && (
                        <button
                          type="button"
                          disabled={isCancelling}
                          onClick={() => setConfirmCancelOrderId(ord.id)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          {isCancelling ? "Cancelling..." : "Cancel Order"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-80 shrink-0 border-l border-slate-200 xl:block">
        {renderPanelBody(false)}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping cart drawer"
        >
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-80 max-w-full border-l border-slate-200 shadow-xl">
            {renderPanelBody(true)}
          </aside>
        </div>
      )}
    </>
  );
}
