"use client";

import { FormEvent, useState } from "react";
import {
  addDishToCartApi,
  ApiClientError,
  compareDishesApi,
  type UiCart,
  type UiDishComparison,
} from "@/lib/frontend-api";
import { DishThumbnail } from "./DishThumbnail";

interface DishCompareModalProps {
  onClose: () => void;
  onAddedToCart: (cart: UiCart, message: string) => void;
}

export function DishCompareModal({
  onClose,
  onAddedToCart,
}: DishCompareModalProps) {
  const [dish1, setDish1] = useState("Masala Dosa");
  const [dish2, setDish2] = useState("Rava Upma");
  const [dish3, setDish3] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [comparison, setComparison] = useState<UiDishComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCompare(e: FormEvent) {
    e.preventDefault();
    const queries = [dish1, dish2, dish3].map((s) => s.trim()).filter(Boolean);
    if (queries.length < 2) {
      setError("Enter at least two dish names to compare.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await compareDishesApi({
        queries,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
      });
      setComparison(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Comparison failed."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleAdd(dishId: string, name: string) {
    setBusyId(dishId);
    setError(null);
    try {
      const cart = await addDishToCartApi(dishId, 1, true);
      onAddedToCart(cart, `Added ${name} from comparison to cart.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not add dish."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Compare Dishes"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Compare Dishes (Up to 3)
            </h2>
            <p className="text-xs text-slate-500">
              Side-by-side prices, prep times, safety compatibility &amp; verified nutrition
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <form
            onSubmit={handleCompare}
            className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-5"
          >
            <input
              type="text"
              value={dish1}
              onChange={(e) => setDish1(e.target.value)}
              placeholder="Dish 1"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <input
              type="text"
              value={dish2}
              onChange={(e) => setDish2(e.target.value)}
              placeholder="Dish 2"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <input
              type="text"
              value={dish3}
              onChange={(e) => setDish3(e.target.value)}
              placeholder="Dish 3 (optional)"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <input
              type="number"
              min={1}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max price ₹"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {loading ? "Comparing..." : "Compare"}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700"
            >
              {error}
            </div>
          )}

          {comparison && (
            <>
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-4 py-3 font-medium text-slate-800">
                {comparison.summary}
              </div>

              {comparison.missingQueries.length > 0 && (
                <div className="text-[11px] text-amber-700">
                  No catalog match found for: {comparison.missingQueries.join(", ")}
                </div>
              )}

              {comparison.servingSizeNote && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] text-amber-800">
                  {comparison.servingSizeNote}
                </div>
              )}
              <div
                className={`grid gap-3 ${
                  comparison.dishes.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"
                }`}
              >
                {comparison.dishes.map((d) => {
                  const isRec = comparison.recommendedDishId === d.dishId;
                  return (
                    <div
                      key={d.dishId}
                      className={`flex flex-col justify-between rounded-xl border p-4 space-y-3 ${
                        isRec
                          ? "border-orange-400 bg-orange-50/20 ring-1 ring-orange-200"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-3">
                          <DishThumbnail
                            name={d.name}
                            imageUrl={d.imageUrl}
                            cuisine={d.cuisine}
                            vegType={d.vegType}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-semibold text-slate-900">
                                {d.name}
                              </span>
                              {isRec && (
                                <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-800">
                                  Best Match
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {d.restaurantName} ({d.restaurantCity})
                            </div>
                          </div>
                        </div>

                        <dl className="divide-y divide-slate-100 text-[11px]">
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Price</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              ₹{d.price}
                            </dd>
                          </div>
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Prep time</dt>
                            <dd className="tabular-nums">{d.prepMinutes} min</dd>
                          </div>
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Cuisine / Spice</dt>
                            <dd>
                              {d.cuisine} · {d.spiceLevel}/5
                            </dd>
                          </div>
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Diet / Jain</dt>
                            <dd>
                              {d.vegType} {d.jainFriendly ? "· Jain ✓" : ""}
                            </dd>
                          </div>
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Safety Check</dt>
                            <dd
                              className={
                                d.eligibleForCart
                                  ? "font-semibold text-emerald-700"
                                  : "font-semibold text-rose-700"
                              }
                            >
                              {d.eligibleForCart ? "Safe & Open" : "Restricted"}
                            </dd>
                          </div>
                          <div className="flex justify-between py-1">
                            <dt className="text-slate-500">Nutrition</dt>
                            <dd className="text-right text-slate-700">
                              {d.nutrition.available
                                ? `${d.nutrition.isVerified ? "Verified" : "Estimated"} · ${d.nutrition.calories ?? "N/A"} kcal · ${d.nutrition.proteinG ?? "N/A"}g prot${d.nutrition.servingSize ? ` (${d.nutrition.servingSize})` : ""}`
                                : "Nutrition information unavailable."}
                            </dd>
                          </div>
                        </dl>

                        {d.safetyReasons.length > 0 && (
                          <div className="rounded bg-rose-50 p-2 text-[11px] text-rose-700">
                            {d.safetyReasons[0]}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!d.eligibleForCart || busyId === d.dishId}
                        onClick={() => void handleAdd(d.dishId, d.name)}
                        className="w-full rounded-lg bg-orange-600 py-2 font-semibold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        {busyId === d.dishId
                          ? "Adding..."
                          : d.eligibleForCart
                            ? "Add to Cart"
                            : "Unavailable"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
