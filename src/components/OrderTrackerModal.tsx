"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiClientError,
  cancelOrderById,
  deleteDishReviewApi,
  deleteRestaurantReviewApi,
  downloadOrderReceiptPdf,
  fetchOrderDetail,
  fetchOrderReviewsApi,
  simulateOrderStep,
  submitDishReviewApi,
  submitRestaurantReviewApi,
  subscribeOrderStream,
  updateDishReviewApi,
  updateRestaurantReviewApi,
  type UiOrder,
  type UiOrderReviewsOverview,
} from "@/lib/frontend-api";
import { DeliveryMapPanel } from "./DeliveryMapPanel";
import { DishThumbnail } from "./DishThumbnail";
import { DishNutritionDetails, NutritionDashboard } from "./NutritionDashboard";

const PIPELINE_STEPS = [
  { key: "PLACED", label: "Placed" },
  { key: "CONFIRMED", label: "Confirmed" },
  { key: "PREPARING", label: "Preparing" },
  { key: "READY_FOR_PICKUP", label: "Ready" },
  { key: "OUT_FOR_DELIVERY", label: "Out for Delivery" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

interface OrderTrackerModalProps {
  order: UiOrder;
  onClose: () => void;
  onOrderUpdated: (updated: UiOrder) => void;
  onOrderFeedback?: (feedback: {
    type: "success" | "error";
    message: string;
  }) => void;
}

function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function OrderTrackerModal({
  order: initialOrder,
  onClose,
  onOrderUpdated,
  onOrderFeedback,
}: OrderTrackerModalProps) {
  const [order, setOrder] = useState<UiOrder>(initialOrder);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number>(() => Date.now());
  const [nextSimAtMs, setNextSimAtMs] = useState<number>(() => Date.now() + 20_000);
  const [simAutoDisabled, setSimAutoDisabled] = useState(false);
  const [busyAction, setBusyAction] = useState<"cancel" | "simulate" | null>(
    null
  );
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewOverview, setReviewOverview] =
    useState<UiOrderReviewsOverview | null>(null);
  const [dishDrafts, setDishDrafts] = useState<
    Record<string, { rating: number; reviewText: string }>
  >({});
  const [restDraft, setRestDraft] = useState({
    overallRating: 5,
    foodQuality: 5,
    packaging: 5,
    deliveryExperience: 5,
    comment: "",
  });
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const refreshOrder = useCallback(async () => {
    try {
      const fresh = await fetchOrderDetail(order.id);
      setOrder(fresh);
      setLastSyncedAtMs(Date.now());
      onOrderUpdated(fresh);
    } catch {
      // Preserve last verified snapshot on transient error
    }
  }, [order.id, onOrderUpdated]);

  const loadReviews = useCallback(async () => {
    try {
      const ov = await fetchOrderReviewsApi(order.id);
      setReviewOverview(ov);
      if (ov.myRestaurantReview) {
        setRestDraft({
          overallRating: ov.myRestaurantReview.overallRating,
          foodQuality: ov.myRestaurantReview.foodQuality,
          packaging: ov.myRestaurantReview.packaging,
          deliveryExperience: ov.myRestaurantReview.deliveryExperience,
          comment: ov.myRestaurantReview.comment ?? "",
        });
      }
      const nextDishDrafts: Record<
        string,
        { rating: number; reviewText: string }
      > = {};
      for (const dr of ov.myDishReviews) {
        nextDishDrafts[dr.dishId] = {
          rating: dr.rating,
          reviewText: dr.reviewText ?? "",
        };
      }
      setDishDrafts((prev) => ({ ...prev, ...nextDishDrafts }));
    } catch {
      // Ignore if backend review overview is unavailable in isolated unit mock
    }
  }, [order.id]);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    void refreshOrder();
    void loadReviews();
  }, [refreshOrder, loadReviews]);

  const isTerminal =
    order.status === "DELIVERED" || order.status === "CANCELLED";
  const canCancel =
    order.status === "PLACED" ||
    order.status === "CONFIRMED" ||
    order.status === "ACCEPTED";

  useEffect(() => {
    if (order.status === "DELIVERED") {
      void loadReviews();
    }
  }, [order.status, loadReviews]);

  // Live 1-second ticker for real-time countdown, elapsed timer, and sync age
  useEffect(() => {
    if (isTerminal) return;
    const secondTick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(secondTick);
  }, [isTerminal]);

  // SSE stream + 3-second polling fallback + 20-second demo auto-advance
  useEffect(() => {
    if (isTerminal) return;
    const unsubscribe = subscribeOrderStream(order.id, (updated) => {
      setOrder(updated);
      setLastSyncedAtMs(Date.now());
      onOrderUpdated(updated);
    });
    const pollTimer = window.setInterval(() => {
      void refreshOrder();
    }, 3_000);

    const simTimer = simAutoDisabled
      ? null
      : window.setInterval(async () => {
          try {
            const updated = await simulateOrderStep(order.id);
            setOrder(updated);
            setLastSyncedAtMs(Date.now());
            setNextSimAtMs(Date.now() + 20_000);
            onOrderUpdated(updated);
          } catch (err) {
            if (err instanceof ApiClientError && err.status === 403) {
              setSimAutoDisabled(true);
            } else {
              void refreshOrder();
            }
          }
        }, 20_000);

    return () => {
      unsubscribe();
      window.clearInterval(pollTimer);
      if (simTimer !== null) window.clearInterval(simTimer);
    };
  }, [isTerminal, onOrderUpdated, order.id, refreshOrder, simAutoDisabled]);

  async function handleConfirmCancel() {
    setBusyAction("cancel");
    setError(null);
    try {
      const updated = await cancelOrderById(
        order.id,
        "Cancelled by customer from order tracker"
      );
      setOrder(updated);
      setConfirmingCancel(false);
      onOrderUpdated(updated);
      onOrderFeedback?.({
        type: "success",
        message: `Order ${updated.orderNumber} has been cancelled.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : "Could not cancel order.";
      setError(msg);
      setConfirmingCancel(false);
      onOrderFeedback?.({ type: "error", message: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSimulateNext() {
    setBusyAction("simulate");
    setError(null);
    try {
      const updated = await simulateOrderStep(order.id);
      setOrder(updated);
      onOrderUpdated(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not advance simulated order status."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadReceipt() {
    setDownloadingPdf(true);
    setError(null);
    try {
      await downloadOrderReceiptPdf(order.id, order.orderNumber);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not download receipt PDF."
      );
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleSaveRestaurantReview() {
    setReviewBusy(true);
    setError(null);
    setReviewNotice(null);
    try {
      const existing = reviewOverview?.myRestaurantReview;
      if (existing) {
        await updateRestaurantReviewApi(existing.id, {
          overallRating: restDraft.overallRating,
          foodQuality: restDraft.foodQuality,
          packaging: restDraft.packaging,
          deliveryExperience: restDraft.deliveryExperience,
          comment: restDraft.comment.trim() || null,
        });
        setReviewNotice("Updated your restaurant review.");
      } else {
        await submitRestaurantReviewApi({
          orderId: order.id,
          overallRating: restDraft.overallRating,
          foodQuality: restDraft.foodQuality,
          packaging: restDraft.packaging,
          deliveryExperience: restDraft.deliveryExperience,
          comment: restDraft.comment.trim() || undefined,
        });
        setReviewNotice("Saved your verified restaurant rating.");
      }
      await loadReviews();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save restaurant review."
      );
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleDeleteRestaurantReview(reviewId: string) {
    setReviewBusy(true);
    setError(null);
    setReviewNotice(null);
    try {
      await deleteRestaurantReviewApi(reviewId);
      setReviewNotice("Deleted your restaurant review.");
      await loadReviews();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not delete restaurant review."
      );
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleSaveDishReview(dishId: string, dishName: string) {
    const draft = dishDrafts[dishId] ?? { rating: 5, reviewText: "" };
    const existing = reviewOverview?.myDishReviews.find(
      (r) => r.dishId === dishId
    );
    setReviewBusy(true);
    setError(null);
    setReviewNotice(null);
    try {
      if (existing) {
        await updateDishReviewApi(existing.id, {
          rating: draft.rating,
          reviewText: draft.reviewText.trim() || null,
        });
        setReviewNotice(`Updated review for ${dishName}.`);
      } else {
        await submitDishReviewApi({
          orderId: order.id,
          dishId,
          rating: draft.rating,
          reviewText: draft.reviewText.trim() || undefined,
        });
        setReviewNotice(`Saved verified rating for ${dishName}.`);
      }
      await loadReviews();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save dish review."
      );
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleDeleteDishReview(reviewId: string, dishName: string) {
    setReviewBusy(true);
    setError(null);
    setReviewNotice(null);
    try {
      await deleteDishReviewApi(reviewId);
      setReviewNotice(`Deleted review for ${dishName}.`);
      await loadReviews();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not delete dish review."
      );
    } finally {
      setReviewBusy(false);
    }
  }

  const normalizedStepKey =
    order.status === "ACCEPTED" ? "CONFIRMED" : order.status;
  const currentStepIndex = PIPELINE_STEPS.findIndex(
    (s) => s.key === normalizedStepKey
  );
  const placedMs = order.createdAt ? new Date(order.createdAt).getTime() : nowMs;
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - placedMs) / 1000));
  const totalEtaSeconds = Math.max(60, (order.etaMinutes || 25) * 60);
  const remainingSeconds = isTerminal
    ? 0
    : Math.max(0, totalEtaSeconds - elapsedSeconds);
  const syncedAgoSeconds = Math.max(
    0,
    Math.floor((nowMs - lastSyncedAtMs) / 1000)
  );
  const nextAutoStepSeconds = Math.max(
    0,
    Math.ceil((nextSimAtMs - nowMs) / 1000)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Order tracker for ${order.orderNumber}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-base font-semibold text-slate-900">
                {order.orderNumber}
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  order.status === "CANCELLED"
                    ? "bg-rose-50 text-rose-700"
                    : order.status === "DELIVERED"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-orange-50 text-orange-700"
                }`}
              >
                {order.status.replace(/_/g, " ")}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {order.restaurant.name} ({order.restaurant.city}) · ETA ~
              {order.etaMinutes} min
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadReceipt()}
              className="rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
            >
              {downloadingPdf ? "Preparing PDF..." : "Download Receipt"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          {/* Status Stepper */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Live Order Status
                </span>
                {!isTerminal && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                    LIVE · {syncedAgoSeconds}s ago
                  </span>
                )}
              </div>
              {!isTerminal && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSimulateNext()}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-orange-400 hover:text-orange-700 disabled:opacity-50"
                >
                  {busyAction === "simulate"
                    ? "Advancing..."
                    : "Advance Status (Simulator)"}
                </button>
              )}
            </div>

            {!isTerminal && (
              <div
                aria-label="Live second-by-second delivery telemetry"
                className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] tabular-nums"
              >
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Elapsed
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatMmSs(elapsedSeconds)}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    ETA Countdown
                  </span>
                  <span className="font-mono font-semibold text-orange-700">
                    {remainingSeconds > 0
                      ? `${formatMmSs(remainingSeconds)} left`
                      : "Arriving shortly"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Live Sync
                  </span>
                  <span className="font-mono font-semibold text-slate-700">
                    {simAutoDisabled
                      ? `Poll ${3 - (syncedAgoSeconds % 3)}s`
                      : `Step ~${nextAutoStepSeconds}s`}
                  </span>
                </div>
              </div>
            )}

            {order.status === "CANCELLED" ? (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                Order cancelled
                {order.cancelledAt
                  ? ` on ${new Date(order.cancelledAt).toLocaleString()}`
                  : ""}
                .
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {PIPELINE_STEPS.map((step, idx) => {
                  const done = currentStepIndex >= idx;
                  const active = currentStepIndex === idx;
                  return (
                    <div key={step.key} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          done ? "bg-orange-600" : "bg-slate-200"
                        }`}
                      />
                      <div
                        className={`text-[11px] leading-tight ${
                          active
                            ? "font-semibold text-orange-700"
                            : done
                              ? "font-medium text-slate-800"
                              : "text-slate-400"
                        }`}
                      >
                        {step.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DeliveryMapPanel
            order={order}
            remainingSeconds={isTerminal ? null : remainingSeconds}
          />

          {/* Items Ordered with Product Thumbnails */}
          {order.items && order.items.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Items Ordered
              </div>
              <ul className="divide-y divide-slate-100">
                {order.items.map((item) => (
                  <li
                    key={item.id}
                    className="py-2.5 first:pt-0 last:pb-0 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <DishThumbnail
                          name={item.name}
                          imageUrl={item.imageUrl}
                          cuisine={order.restaurant.cuisine}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {item.quantity} × ₹{item.unitPrice}
                          </div>
                        </div>
                      </div>
                      <div className="text-xs font-semibold text-slate-900 tabular-nums">
                        ₹{item.lineTotal}
                      </div>
                    </div>
                    {item.nutritionSnapshot && (
                      <DishNutritionDetails
                        nutrition={item.nutritionSnapshot}
                        quantity={item.quantity}
                      />
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-between border-t border-slate-100 pt-2.5 text-xs font-semibold text-slate-900 tabular-nums">
                <span>Total Paid</span>
                <span>₹{order.total}</span>
              </div>
            </div>
          )}

          {order.nutritionSummary && (
            <NutritionDashboard
              title="Order Nutrition Snapshot (Frozen at Checkout)"
              summary={order.nutritionSummary}
            />
          )}

          {/* Status History Log */}
          {order.statusHistory && order.statusHistory.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Status History
              </div>
              <ul className="space-y-2 text-xs">
                {order.statusHistory.map((h) => (
                  <li
                    key={h.id}
                    className="flex items-start justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">
                        {h.status.replace(/_/g, " ")}
                      </span>
                      {h.note && (
                        <span className="ml-1.5 text-slate-600">— {h.note}</span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {new Date(h.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Ratings & Feedback Section */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Ratings &amp; Verified Feedback
                </div>
                {reviewOverview?.restaurantSummary && (
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {order.restaurant.name}:{" "}
                    {reviewOverview.restaurantSummary.reviewCount > 0 &&
                    reviewOverview.restaurantSummary.averageRating != null
                      ? `${reviewOverview.restaurantSummary.averageRating} / 5 (${reviewOverview.restaurantSummary.reviewCount} verified review(s))`
                      : "No verified customer reviews yet"}
                  </div>
                )}
              </div>
            </div>

            {reviewNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
                {reviewNotice}
              </div>
            )}

            {order.status !== "DELIVERED" ? (
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                Ratings and reviews become available once this order is{" "}
                <span className="font-semibold text-slate-700">DELIVERED</span>.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Restaurant Rating */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                  <div className="font-semibold text-slate-900">
                    Rate {order.restaurant.name}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        ["overallRating", "Overall"],
                        ["foodQuality", "Food Quality"],
                        ["packaging", "Packaging"],
                        ["deliveryExperience", "Delivery"],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="space-y-1 text-[11px]">
                        <span className="block text-slate-600">{label}</span>
                        <select
                          aria-label={`Restaurant ${label} rating`}
                          disabled={reviewBusy}
                          value={restDraft[field]}
                          onChange={(e) =>
                            setRestDraft((prev) => ({
                              ...prev,
                              [field]: Number(e.target.value),
                            }))
                          }
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          {[5, 4, 3, 2, 1].map((star) => (
                            <option key={star} value={star}>
                              {star} ★
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={restDraft.comment}
                    onChange={(e) =>
                      setRestDraft((prev) => ({
                        ...prev,
                        comment: e.target.value,
                      }))
                    }
                    placeholder="Optional restaurant review comment..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => void handleSaveRestaurantReview()}
                      className="rounded-lg bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                    >
                      {reviewOverview?.myRestaurantReview
                        ? "Update Restaurant Review"
                        : "Submit Restaurant Review"}
                    </button>
                    {reviewOverview?.myRestaurantReview && (
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() =>
                          void handleDeleteRestaurantReview(
                            reviewOverview.myRestaurantReview!.id
                          )
                        }
                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 font-medium text-rose-700 hover:bg-rose-50"
                      >
                        Delete Review
                      </button>
                    )}
                  </div>
                </div>

                {/* Dish Ratings */}
                {order.items && order.items.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-900">
                      Rate Dishes Ordered
                    </div>
                    {order.items.map((item) => {
                      const existing = reviewOverview?.myDishReviews.find(
                        (r) => r.dishId === item.dishId
                      );
                      const draft = dishDrafts[item.dishId] ?? {
                        rating: 5,
                        reviewText: "",
                      };
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-slate-200 p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">
                              {item.name}
                            </span>
                            <select
                              aria-label={`Rate ${item.name}`}
                              disabled={reviewBusy}
                              value={draft.rating}
                              onChange={(e) =>
                                setDishDrafts((prev) => ({
                                  ...prev,
                                  [item.dishId]: {
                                    ...draft,
                                    rating: Number(e.target.value),
                                  },
                                }))
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                            >
                              {[5, 4, 3, 2, 1].map((star) => (
                                <option key={star} value={star}>
                                  {star} ★
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              type="text"
                              value={draft.reviewText}
                              onChange={(e) =>
                                setDishDrafts((prev) => ({
                                  ...prev,
                                  [item.dishId]: {
                                    ...draft,
                                    reviewText: e.target.value,
                                  },
                                }))
                              }
                              placeholder={`Review ${item.name} (optional)`}
                              className="flex-1 min-w-[160px] rounded border border-slate-300 px-2 py-1 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={() =>
                                void handleSaveDishReview(item.dishId, item.name)
                              }
                              className="rounded border border-orange-600 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-100"
                            >
                              {existing ? "Update" : "Rate Dish"}
                            </button>
                            {existing && (
                              <button
                                type="button"
                                disabled={reviewBusy}
                                onClick={() =>
                                  void handleDeleteDishReview(
                                    existing.id,
                                    item.name
                                  )
                                }
                                className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {confirmingCancel && canCancel && (
            <div
              role="alertdialog"
              aria-label="Confirm order cancellation"
              className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs"
            >
              <div className="font-semibold text-rose-900">
                Confirm cancellation for {order.orderNumber}?
              </div>
              <p className="mt-1 text-rose-800">
                Cancelling this order cannot be reversed once submitted.
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmingCancel(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Keep Order
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleConfirmCancel()}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {busyAction === "cancel"
                    ? "Cancelling..."
                    : "Confirm Cancellation"}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-[11px] text-slate-500">
            {canCancel
              ? "Orders can only be cancelled while PLACED, CONFIRMED, or ACCEPTED."
              : order.status === "CANCELLED"
                ? "This order has been cancelled."
                : "Kitchen preparation has started; cancellation is disabled."}
          </div>
          {canCancel && !confirmingCancel && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => setConfirmingCancel(true)}
              className="rounded-lg border border-rose-300 bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              Cancel Order
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
