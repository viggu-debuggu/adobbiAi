"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { DietPreference } from "@twiggy/shared";
import {
  addDishToCartApi,
  addManualMealLogApi,
  ApiClientError,
  confirmCartModificationApi,
  deleteManualMealLogApi,
  extractDishSentimentMap,
  fetchNutritionDishes,
  fetchTasteProfile,
  fetchTodayNutritionTrackerApi,
  previewCartModificationApi,
  sendDishFeedback,
  updateDailyNutritionGoalsApi,
  type UiCart,
  type UiCartModificationPreview,
  type UiDailyTracker,
  type UiNutritionDish,
} from "@/lib/frontend-api";
import { DishThumbnail } from "./DishThumbnail";
import { DishNutritionDetails, NutritionDashboard } from "./NutritionDashboard";

interface NutritionModalProps {
  cart?: UiCart | null;
  onClose: () => void;
  onAddedToCart: (cart: UiCart, message: string) => void;
}

function GoalProgressRow({
  label,
  unit,
  consumed,
  goal,
  remaining,
  progressPct,
  colorClass,
}: {
  label: string;
  unit: string;
  consumed: number | null;
  goal: number | null;
  remaining: number | null;
  progressPct: number | null;
  colorClass: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
      <div className="flex items-center justify-between text-xs tabular-nums">
        <span className="font-semibold text-slate-800">{label}</span>
        <span className="font-semibold text-slate-900">
          {consumed != null ? `${consumed}${unit}` : "0" + unit}
          {goal != null ? ` / ${goal}${unit}` : ""}
        </span>
      </div>
      {goal != null ? (
        <>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-all ${colorClass}`}
              style={{ width: `${Math.min(100, progressPct ?? 0)}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
            <span>{progressPct ?? 0}% of goal</span>
            <span>Remaining: {remaining ?? 0}{unit}</span>
          </div>
        </>
      ) : (
        <div className="text-[11px] text-slate-500">
          No daily goal set
        </div>
      )}
    </div>
  );
}

export function NutritionModal({
  cart,
  onClose,
  onAddedToCart,
}: NutritionModalProps) {
  const [activeTab, setActiveTab] = useState<"order" | "tracker">("order");

  // Feature 2: Nutrition-Based Ordering filters
  const [query, setQuery] = useState("");
  const [restaurantQuery, setRestaurantQuery] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [minProtein, setMinProtein] = useState("");
  const [maxCalories, setMaxCalories] = useState("");
  const [maxCarbs, setMaxCarbs] = useState("");
  const [maxFat, setMaxFat] = useState("");
  const [minFiber, setMinFiber] = useState("");
  const [maxSodium, setMaxSodium] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [mealType, setMealType] = useState<
    "" | "breakfast" | "lunch" | "dinner" | "snacks"
  >("");
  const [dietFilter, setDietFilter] = useState<"" | DietPreference>("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [dishes, setDishes] = useState<
    Array<UiNutritionDish & { mealTypes?: string[] }>
  >([]);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [estimatedCount, setEstimatedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentimentNotice, setSentimentNotice] = useState<string | null>(null);
  const [sentimentMap, setSentimentMap] = useState<
    Record<string, "LIKE" | "DISLIKE">
  >({});

  // Replacement confirmation preview state (Feature 4 & 5)
  const [pendingSwap, setPendingSwap] =
    useState<UiCartModificationPreview | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);

  // Feature 3: Today's Nutrition Tracker state
  const [tracker, setTracker] = useState<UiDailyTracker | null>(null);
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [showGoalsForm, setShowGoalsForm] = useState(false);
  const [goalCal, setGoalCal] = useState("");
  const [goalPro, setGoalPro] = useState("");
  const [goalCarbs, setGoalCarbs] = useState("");
  const [goalFat, setGoalFat] = useState("");
  const [goalFiber, setGoalFiber] = useState("");
  const [goalSodium, setGoalSodium] = useState("");
  const [goalTz, setGoalTz] = useState("Asia/Kolkata");
  const [goalsSaving, setGoalsSaving] = useState(false);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualMealType, setManualMealType] = useState<
    "breakfast" | "lunch" | "dinner" | "snacks"
  >("lunch");
  const [manualServing, setManualServing] = useState("");
  const [manualCal, setManualCal] = useState("");
  const [manualPro, setManualPro] = useState("");
  const [manualCarbs, setManualCarbs] = useState("");
  const [manualFat, setManualFat] = useState("");
  const [manualFiber, setManualFiber] = useState("");
  const [manualSodium, setManualSodium] = useState("");
  const [manualSaving, setManualSaving] = useState(false);

  const loadDishes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchNutritionDishes({
        verifiedOnly,
        query: query.trim() || undefined,
        restaurantQuery: restaurantQuery.trim() || undefined,
        minProteinG: minProtein ? Number(minProtein) : undefined,
        maxCalories: maxCalories ? Number(maxCalories) : undefined,
        maxCarbsG: maxCarbs ? Number(maxCarbs) : undefined,
        maxFatG: maxFat ? Number(maxFat) : undefined,
        minFiberG: minFiber ? Number(minFiber) : undefined,
        maxSodiumMg: maxSodium ? Number(maxSodium) : undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        mealType: mealType || undefined,
        dietFilter: dietFilter || undefined,
        allowOrderDietSwitch: Boolean(dietFilter),
      });
      setDishes(data.dishes);
      setVerifiedCount(data.verifiedDishesInCatalog);
      setEstimatedCount(data.estimatedDishesInCatalog ?? 0);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load nutrition dishes."
      );
    } finally {
      setLoading(false);
    }
  }, [
    verifiedOnly,
    query,
    restaurantQuery,
    minProtein,
    maxCalories,
    maxCarbs,
    maxFat,
    minFiber,
    maxSodium,
    maxPrice,
    mealType,
    dietFilter,
  ]);

  const loadTracker = useCallback(async () => {
    setTrackerLoading(true);
    setError(null);
    try {
      const browserTz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "Asia/Kolkata";
      const data = await fetchTodayNutritionTrackerApi(undefined, browserTz);
      setTracker(data);
      setGoalCal(
        data.goals.dailyCalorieGoal != null
          ? String(data.goals.dailyCalorieGoal)
          : ""
      );
      setGoalPro(
        data.goals.dailyProteinGoal != null
          ? String(data.goals.dailyProteinGoal)
          : ""
      );
      setGoalCarbs(
        data.goals.dailyCarbsGoal != null ? String(data.goals.dailyCarbsGoal) : ""
      );
      setGoalFat(
        data.goals.dailyFatGoal != null ? String(data.goals.dailyFatGoal) : ""
      );
      setGoalFiber(
        data.goals.dailyFiberGoal != null ? String(data.goals.dailyFiberGoal) : ""
      );
      setGoalSodium(
        data.goals.dailySodiumGoal != null
          ? String(data.goals.dailySodiumGoal)
          : ""
      );
      setGoalTz(data.goals.timezone || browserTz || "Asia/Kolkata");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load today's nutrition tracker."
      );
    } finally {
      setTrackerLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDishes();
  }, [loadDishes]);

  useEffect(() => {
    let active = true;
    void fetchTasteProfile()
      .then((tp) => {
        if (!active) return;
        setSentimentMap(extractDishSentimentMap(tp));
      })
      .catch(() => {
        // Non-fatal if taste profile endpoint is unavailable in isolated unit tests
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSentiment(
    dish: UiNutritionDish,
    target: "LIKE" | "DISLIKE"
  ) {
    setBusyId(dish.dishId);
    setError(null);
    setSentimentNotice(null);
    const current = sentimentMap[dish.dishId] ?? null;
    const action = current === target ? "CLEAR_SENTIMENT" : target;
    try {
      const updated = await sendDishFeedback({ dishId: dish.dishId, action });
      setSentimentMap(extractDishSentimentMap(updated));
      setSentimentNotice(
        action === "LIKE"
          ? `Liked ${dish.name} — saved to your taste profile.`
          : action === "DISLIKE"
            ? `Disliked ${dish.name} — saved to your taste profile.`
            : `Cleared feedback for ${dish.name}.`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save dish feedback."
      );
    } finally {
      setBusyId(null);
    }
  }

  useEffect(() => {
    if (activeTab === "tracker") {
      void loadTracker();
    }
  }, [activeTab, loadTracker]);

  async function handleAdd(dish: UiNutritionDish) {
    setBusyId(dish.dishId);
    setError(null);
    try {
      const updatedCart = await addDishToCartApi(
        dish.dishId,
        1,
        false,
        dietFilter || undefined
      );
      onAddedToCart(updatedCart, `Added ${dish.name} to cart.`);
    } catch (err) {
      // If dish conflicts with restaurant or user has cart items, generate explicit replacement preview
      if (
        err instanceof ApiClientError &&
        (err.code === "CART_RESTAURANT_CONFLICT" || err.code === "DIET_VIOLATION") &&
        cart &&
        cart.items.length > 0
      ) {
        try {
          const preview = await previewCartModificationApi({
            targetDishId: dish.dishId,
            targetQuantity: 1,
            requestedOrderDiet: dietFilter || undefined,
          });
          setPendingSwap(preview);
          return;
        } catch (previewErr) {
          setError(
            previewErr instanceof ApiClientError
              ? previewErr.message
              : "Could not prepare cart replacement."
          );
          return;
        }
      }
      setError(
        err instanceof ApiClientError ? err.message : "Could not add dish."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handlePreviewSwap(dish: UiNutritionDish) {
    setBusyId(dish.dishId);
    setError(null);
    try {
      const preview = await previewCartModificationApi({
        targetDishId: dish.dishId,
        targetQuantity: 1,
        requestedOrderDiet: dietFilter || undefined,
      });
      setPendingSwap(preview);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not generate swap preview."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmSwap() {
    if (!pendingSwap?.targetDish) return;
    setSwapBusy(true);
    setError(null);
    try {
      const result = await confirmCartModificationApi({
        sourceDishId: pendingSwap.sourceItem?.dishId,
        targetDishId: pendingSwap.targetDish.dishId,
        targetQuantity: pendingSwap.targetDish.quantity,
        confirmRestaurantSwitch: pendingSwap.restaurantChanged,
        requestedOrderDiet: dietFilter || undefined,
      });
      setPendingSwap(null);
      onAddedToCart(
        result.cart,
        `Updated cart with ${result.modification.targetDish?.name ?? "selected dish"}.`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not apply replacement."
      );
    } finally {
      setSwapBusy(false);
    }
  }

  async function handleSaveGoals(e: FormEvent) {
    e.preventDefault();
    setGoalsSaving(true);
    setError(null);
    try {
      await updateDailyNutritionGoalsApi({
        dailyCalorieGoal: goalCal.trim() ? Number(goalCal) : null,
        dailyProteinGoal: goalPro.trim() ? Number(goalPro) : null,
        dailyCarbsGoal: goalCarbs.trim() ? Number(goalCarbs) : null,
        dailyFatGoal: goalFat.trim() ? Number(goalFat) : null,
        dailyFiberGoal: goalFiber.trim() ? Number(goalFiber) : null,
        dailySodiumGoal: goalSodium.trim() ? Number(goalSodium) : null,
        timezone: goalTz.trim() || "Asia/Kolkata",
      });
      setShowGoalsForm(false);
      await loadTracker();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not save goals."
      );
    } finally {
      setGoalsSaving(false);
    }
  }

  async function handleAddManualMeal(e: FormEvent) {
    e.preventDefault();
    if (!manualName.trim()) {
      setError("Enter a meal name.");
      return;
    }
    setManualSaving(true);
    setError(null);
    try {
      await addManualMealLogApi({
        mealName: manualName.trim(),
        mealType: manualMealType,
        servingSize: manualServing.trim() || undefined,
        caloriesKcal: manualCal.trim() ? Number(manualCal) : null,
        proteinGrams: manualPro.trim() ? Number(manualPro) : null,
        carbohydrateGrams: manualCarbs.trim() ? Number(manualCarbs) : null,
        fatGrams: manualFat.trim() ? Number(manualFat) : null,
        fiberGrams: manualFiber.trim() ? Number(manualFiber) : null,
        sodiumMg: manualSodium.trim() ? Number(manualSodium) : null,
      });
      setManualName("");
      setManualServing("");
      setManualCal("");
      setManualPro("");
      setManualCarbs("");
      setManualFat("");
      setManualFiber("");
      setManualSodium("");
      setShowManualForm(false);
      await loadTracker();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not log meal."
      );
    } finally {
      setManualSaving(false);
    }
  }

  async function handleDeleteManual(id: string) {
    setError(null);
    try {
      await deleteManualMealLogApi(id);
      await loadTracker();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not delete meal log."
      );
    }
  }

  function applyQuickPreset(preset: "high_protein" | "low_cal" | "reset") {
    if (preset === "high_protein") {
      setMinProtein("20");
      setMaxCalories("");
    } else if (preset === "low_cal") {
      setMaxCalories("500");
      setMinProtein("");
    } else {
      setQuery("");
      setRestaurantQuery("");
      setMinProtein("");
      setMaxCalories("");
      setMaxCarbs("");
      setMaxFat("");
      setMinFiber("");
      setMaxSodium("");
      setMaxPrice("");
      setMealType("");
      setDietFilter("");
      setVerifiedOnly(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Nutrition Details"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 sm:text-lg">
              Nutrition Details &amp; Safe Filtering
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Verified nutrition records in catalog:{" "}
              <span className="font-semibold text-emerald-700 tabular-nums">
                {verifiedCount}
              </span>
              {estimatedCount > 0 && (
                <>
                  {" · Estimated: "}
                  <span className="font-semibold text-amber-700 tabular-nums">
                    {estimatedCount}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="Nutrition sections"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "order"}
                onClick={() => setActiveTab("order")}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  activeTab === "order"
                    ? "bg-white text-orange-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Nutrition Ordering
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "tracker"}
                onClick={() => setActiveTab("tracker")}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  activeTab === "tracker"
                    ? "bg-white text-orange-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Today&apos;s Tracker
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            >
              Close
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700"
            >
              {error}
            </div>
          )}

          {pendingSwap && (
            <div
              role="region"
              aria-label="Replacement confirmation"
              className="rounded-xl border-2 border-orange-400 bg-orange-50/70 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Confirm Cart Replacement
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-orange-800 ring-1 ring-orange-200 tabular-nums">
                  {pendingSwap.pricing.priceDelta >= 0
                    ? `+₹${pendingSwap.pricing.priceDelta}`
                    : `-₹${Math.abs(pendingSwap.pricing.priceDelta)}`}{" "}
                  · New total ₹{pendingSwap.pricing.newTotal}
                </span>
              </div>
              <p className="text-xs text-slate-700">{pendingSwap.summaryMessage}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={swapBusy}
                  onClick={() => void handleConfirmSwap()}
                  className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {swapBusy ? "Updating..." : "Confirm Replacement"}
                </button>
                <button
                  type="button"
                  disabled={swapBusy}
                  onClick={() => setPendingSwap(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {activeTab === "tracker" ? (
            <div className="space-y-4">
              {trackerLoading || !tracker ? (
                <div className="p-6 text-center text-slate-500">
                  Loading today&apos;s nutrition tracker...
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900">
                        Today&apos;s Nutrition Intake ({tracker.localDate})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Timezone: {tracker.timeZone} · {tracker.completedOrderCount} Twiggy order(s),{" "}
                        {tracker.manualMealCount} manual meal(s)
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowGoalsForm((v) => !v)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300"
                      >
                        {showGoalsForm ? "Hide Goals" : "Set Daily Goals"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowManualForm((v) => !v)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        {showManualForm ? "Cancel Log" : "+ Log Outside Meal"}
                      </button>
                    </div>
                  </div>

                  {showGoalsForm && (
                    <form
                      onSubmit={handleSaveGoals}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                    >
                      <div className="font-semibold text-slate-900">
                        Personal Daily Nutrition Goals (Optional — user-defined only)
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Calories goal (kcal)
                          </span>
                          <input
                            type="number"
                            value={goalCal}
                            onChange={(e) => setGoalCal(e.target.value)}
                            placeholder="e.g. 2000"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Protein goal (g)
                          </span>
                          <input
                            type="number"
                            value={goalPro}
                            onChange={(e) => setGoalPro(e.target.value)}
                            placeholder="e.g. 100"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Carbohydrates goal (g)
                          </span>
                          <input
                            type="number"
                            value={goalCarbs}
                            onChange={(e) => setGoalCarbs(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Fat goal (g)
                          </span>
                          <input
                            type="number"
                            value={goalFat}
                            onChange={(e) => setGoalFat(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Fiber goal (g)
                          </span>
                          <input
                            type="number"
                            value={goalFiber}
                            onChange={(e) => setGoalFiber(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-slate-600">
                            Sodium goal (mg)
                          </span>
                          <input
                            type="number"
                            value={goalSodium}
                            onChange={(e) => setGoalSodium(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={goalsSaving}
                        className="rounded-lg bg-orange-600 px-3.5 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                      >
                        {goalsSaving ? "Saving..." : "Save Daily Goals"}
                      </button>
                    </form>
                  )}

                  {showManualForm && (
                    <form
                      onSubmit={handleAddManualMeal}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                    >
                      <div className="font-semibold text-slate-900">
                        Log Outside Meal (stored separately from Twiggy orders)
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <input
                          type="text"
                          value={manualName}
                          onChange={(e) => setManualName(e.target.value)}
                          placeholder="Meal name (required)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                          required
                        />
                        <select
                          value={manualMealType}
                          onChange={(e) =>
                            setManualMealType(
                              e.target.value as
                                | "breakfast"
                                | "lunch"
                                | "dinner"
                                | "snacks"
                            )
                          }
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                        >
                          <option value="breakfast">Breakfast</option>
                          <option value="lunch">Lunch</option>
                          <option value="dinner">Dinner</option>
                          <option value="snacks">Snacks</option>
                        </select>
                        <input
                          type="text"
                          value={manualServing}
                          onChange={(e) => setManualServing(e.target.value)}
                          placeholder="Serving size (e.g. 1 bowl)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                        />
                        <input
                          type="number"
                          value={manualCal}
                          onChange={(e) => setManualCal(e.target.value)}
                          placeholder="Calories (kcal)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                        <input
                          type="number"
                          value={manualPro}
                          onChange={(e) => setManualPro(e.target.value)}
                          placeholder="Protein (g)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                        <input
                          type="number"
                          value={manualCarbs}
                          onChange={(e) => setManualCarbs(e.target.value)}
                          placeholder="Carbs (g)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                        <input
                          type="number"
                          value={manualFat}
                          onChange={(e) => setManualFat(e.target.value)}
                          placeholder="Fat (g)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                        <input
                          type="number"
                          value={manualFiber}
                          onChange={(e) => setManualFiber(e.target.value)}
                          placeholder="Fiber (g)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                        <input
                          type="number"
                          value={manualSodium}
                          onChange={(e) => setManualSodium(e.target.value)}
                          placeholder="Sodium (mg)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={manualSaving}
                        className="rounded-lg bg-orange-600 px-3.5 py-1.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                      >
                        {manualSaving ? "Logging..." : "Save Outside Meal"}
                      </button>
                    </form>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <GoalProgressRow
                      label="Calories"
                      unit=" kcal"
                      consumed={tracker.progress.calories.consumed}
                      goal={tracker.progress.calories.goal}
                      remaining={tracker.progress.calories.remaining}
                      progressPct={tracker.progress.calories.progressPct}
                      colorClass="bg-orange-500"
                    />
                    <GoalProgressRow
                      label="Protein"
                      unit=" g"
                      consumed={tracker.progress.proteinG.consumed}
                      goal={tracker.progress.proteinG.goal}
                      remaining={tracker.progress.proteinG.remaining}
                      progressPct={tracker.progress.proteinG.progressPct}
                      colorClass="bg-emerald-500"
                    />
                    <GoalProgressRow
                      label="Carbohydrates"
                      unit=" g"
                      consumed={tracker.progress.carbsG.consumed}
                      goal={tracker.progress.carbsG.goal}
                      remaining={tracker.progress.carbsG.remaining}
                      progressPct={tracker.progress.carbsG.progressPct}
                      colorClass="bg-sky-500"
                    />
                    <GoalProgressRow
                      label="Total Fat"
                      unit=" g"
                      consumed={tracker.progress.fatG.consumed}
                      goal={tracker.progress.fatG.goal}
                      remaining={tracker.progress.fatG.remaining}
                      progressPct={tracker.progress.fatG.progressPct}
                      colorClass="bg-amber-500"
                    />
                    <GoalProgressRow
                      label="Dietary Fiber"
                      unit=" g"
                      consumed={tracker.progress.fiberG.consumed}
                      goal={tracker.progress.fiberG.goal}
                      remaining={tracker.progress.fiberG.remaining}
                      progressPct={tracker.progress.fiberG.progressPct}
                      colorClass="bg-teal-500"
                    />
                    <GoalProgressRow
                      label="Sodium"
                      unit=" mg"
                      consumed={tracker.progress.sodiumMg.consumed}
                      goal={tracker.progress.sodiumMg.goal}
                      remaining={tracker.progress.sodiumMg.remaining}
                      progressPct={tracker.progress.sodiumMg.progressPct}
                      colorClass="bg-slate-600"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        Today&apos;s Meals &amp; Completed Orders
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        Sugar total:{" "}
                        {tracker.consumed.sugarG != null
                          ? `${tracker.consumed.sugarG} g`
                          : "0 g"}
                      </span>
                    </div>
                    {tracker.entries.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-slate-500">
                        No completed orders or logged meals recorded today.
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {tracker.entries.map((entry) => (
                          <li
                            key={entry.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    entry.sourceType === "MANUAL"
                                      ? "bg-slate-100 text-slate-700"
                                      : "bg-orange-50 text-orange-700"
                                  }`}
                                >
                                  {entry.sourceType === "MANUAL"
                                    ? "Manual Entry"
                                    : "Twiggy Order"}
                                </span>
                                <span className="truncate font-semibold text-slate-900">
                                  {entry.title}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                {entry.subtitle}
                              </div>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-700 tabular-nums">
                              <span>
                                {entry.calories != null
                                  ? `${entry.calories} kcal`
                                  : "N/A"}
                              </span>
                              <span>
                                {entry.proteinG != null
                                  ? `${entry.proteinG}g pro`
                                  : ""}
                              </span>
                              {entry.sourceType === "MANUAL" && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteManual(entry.id)}
                                  className="text-rose-600 hover:underline"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              {cart && cart.items.length > 0 && (
                <NutritionDashboard
                  title="Current Order Nutrition Dashboard"
                  summary={cart.nutritionSummary}
                />
              )}

              {/* Quick Presets + Diet / Meal Filters */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyQuickPreset("high_protein")}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        minProtein === "20"
                          ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      High Protein (20g+)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset("low_cal")}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        maxCalories === "500"
                          ? "border-orange-500 bg-orange-50 text-orange-800"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      Low Calorie (≤500 kcal)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDietFilter((d) => (d === "veg" ? "" : "veg"))
                      }
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        dietFilter === "veg"
                          ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      Veg
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDietFilter((d) => (d === "nonveg" ? "" : "nonveg"))
                      }
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        dietFilter === "nonveg"
                          ? "border-rose-500 bg-rose-50 text-rose-800"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      Non-Veg
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset("reset")}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                    >
                      Reset
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((s) => !s)}
                    className="text-[11px] font-semibold text-orange-700 hover:underline"
                  >
                    {showAdvanced ? "Fewer filters" : "More nutrition filters"}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search dish name"
                    className="min-w-[140px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <select
                    aria-label="Meal type"
                    value={mealType}
                    onChange={(e) =>
                      setMealType(
                        e.target.value as
                          | ""
                          | "breakfast"
                          | "lunch"
                          | "dinner"
                          | "snacks"
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">All Meals</option>
                    <option value="breakfast">Breakfast</option>
                    <option value="lunch">Lunch</option>
                    <option value="dinner">Dinner</option>
                    <option value="snacks">Snacks</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={minProtein}
                    onChange={(e) => setMinProtein(e.target.value)}
                    placeholder="Min protein (g)"
                    className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                  />
                  <input
                    type="number"
                    min={0}
                    value={maxCalories}
                    onChange={(e) => setMaxCalories(e.target.value)}
                    placeholder="Max kcal"
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={verifiedOnly}
                      onChange={(e) => setVerifiedOnly(e.target.checked)}
                    />
                    Verified only
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadDishes()}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
                  >
                    Filter
                  </button>
                </div>

                {showAdvanced && (
                  <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3 lg:grid-cols-6">
                    <input
                      type="number"
                      min={0}
                      value={maxCarbs}
                      onChange={(e) => setMaxCarbs(e.target.value)}
                      placeholder="Max carbs (g)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      value={maxFat}
                      onChange={(e) => setMaxFat(e.target.value)}
                      placeholder="Max fat (g)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      value={minFiber}
                      onChange={(e) => setMinFiber(e.target.value)}
                      placeholder="Min fiber (g)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      value={maxSodium}
                      onChange={(e) => setMaxSodium(e.target.value)}
                      placeholder="Max sodium (mg)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                      placeholder="Max ₹ price"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                    />
                    <input
                      type="text"
                      value={restaurantQuery}
                      onChange={(e) => setRestaurantQuery(e.target.value)}
                      placeholder="Restaurant name"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                )}
              </div>

              {sentimentNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  {sentimentNotice}
                </div>
              )}

              {loading ? (
                <div className="p-6 text-center text-slate-500">
                  Loading safe dishes...
                </div>
              ) : dishes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500">
                  No safe dishes matched your current nutrition filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  {dishes.map((d) => {
                    const sentiment = sentimentMap[d.dishId] ?? null;
                    return (
                    <div
                      key={d.dishId}
                      className="flex h-full flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-2.5">
                          <DishThumbnail
                            name={d.name}
                            imageUrl={d.imageUrl}
                            cuisine={d.cuisine}
                            vegType={d.vegType}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {d.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {d.restaurantName} · ₹{d.price}
                            </div>
                          </div>
                        </div>

                        <DishNutritionDetails nutrition={d.nutrition} />
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">
                            Spice {d.spiceLevel}/5 · {d.prepMinutes}m
                          </span>
                          <button
                            type="button"
                            aria-label={`Like ${d.name}`}
                            aria-pressed={sentiment === "LIKE"}
                            disabled={busyId === d.dishId}
                            onClick={() => void handleSentiment(d, "LIKE")}
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                              sentiment === "LIKE"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                            }`}
                          >
                            👍
                          </button>
                          <button
                            type="button"
                            aria-label={`Dislike ${d.name}`}
                            aria-pressed={sentiment === "DISLIKE"}
                            disabled={busyId === d.dishId}
                            onClick={() => void handleSentiment(d, "DISLIKE")}
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                              sentiment === "DISLIKE"
                                ? "border-rose-600 bg-rose-600 text-white"
                                : "border-slate-200 bg-white text-rose-700 hover:border-rose-300 hover:bg-rose-50"
                            }`}
                          >
                            👎
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {cart && cart.items.length > 0 && (
                            <button
                              type="button"
                              disabled={busyId === d.dishId}
                              onClick={() => void handlePreviewSwap(d)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 disabled:opacity-50"
                            >
                              Swap
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === d.dishId}
                            onClick={() => void handleAdd(d)}
                            className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                          >
                            {busyId === d.dishId ? "Adding..." : "Add to Cart"}
                          </button>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
