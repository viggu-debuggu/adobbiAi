"use client";

import type {
  UiNutritionAggregateSummary,
  UiNutritionInfo,
} from "@/lib/frontend-api";

interface NutritionDashboardProps {
  title?: string;
  summary: UiNutritionAggregateSummary | null | undefined;
  compact?: boolean;
}

function MacroBar({
  label,
  value,
  unit,
  referenceMax,
  colorClass,
}: {
  label: string;
  value: number | null;
  unit: string;
  referenceMax: number;
  colorClass: string;
}) {
  const pct =
    value != null && referenceMax > 0
      ? Math.min(100, Math.round((value / referenceMax) * 100))
      : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] tabular-nums">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="font-semibold text-slate-900">
          {value != null ? `${value}${unit}` : "Not available"}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${colorClass}`}
          style={{ width: `${value != null ? Math.max(4, pct) : 0}%` }}
        />
      </div>
    </div>
  );
}

export function NutritionDashboard({
  title = "Order Nutrition Summary",
  summary,
  compact = false,
}: NutritionDashboardProps) {
  if (!summary || summary.totalDishCount === 0) {
    return null;
  }

  const isUnavailable = summary.completeness === "UNAVAILABLE";
  const isPartial = summary.completeness === "PARTIAL";

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-semibold text-slate-900">{title}</h4>
          <p className="text-[11px] text-slate-500">{summary.statusLabel}</p>
        </div>

        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            isUnavailable
              ? "bg-slate-100 text-slate-600"
              : isPartial
                ? "bg-amber-50 text-amber-800 border border-amber-200"
                : summary.hasEstimatedValues
                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                  : "bg-emerald-50 text-emerald-700 border border-emerald-200"
          }`}
        >
          {isUnavailable
            ? "Unavailable"
            : isPartial
              ? `Incomplete (${summary.coveredDishCount}/${summary.totalDishCount})`
              : summary.hasEstimatedValues
                ? "Estimated"
                : "Verified"}
        </span>
      </div>

      {isUnavailable ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          Nutrition information unavailable. None of the dishes in this selection
          have verified or documented nutritional data yet.
        </div>
      ) : (
        <>
          {isPartial && summary.missingDishes.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              Incomplete total — missing nutrition data for:{" "}
              <span className="font-semibold">
                {summary.missingDishes.join(", ")}
              </span>
              . Totals below cover only {summary.coveredItemCount} of{" "}
              {summary.totalItemCount} item(s).
            </div>
          )}

          {/* Core Macro Progress Bars */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <MacroBar
              label="Calories"
              value={summary.totals.calories}
              unit=" kcal"
              referenceMax={2000}
              colorClass="bg-orange-500"
            />
            <MacroBar
              label="Protein"
              value={summary.totals.proteinG}
              unit="g"
              referenceMax={60}
              colorClass="bg-emerald-500"
            />
            <MacroBar
              label="Carbohydrates"
              value={summary.totals.carbsG}
              unit="g"
              referenceMax={275}
              colorClass="bg-sky-500"
            />
            <MacroBar
              label="Total Fat"
              value={summary.totals.fatG}
              unit="g"
              referenceMax={70}
              colorClass="bg-amber-500"
            />
          </div>

          {!compact && (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px] sm:grid-cols-4 tabular-nums">
              <div>
                <div className="text-slate-500">Saturated Fat</div>
                <div className="font-semibold text-slate-900">
                  {summary.totals.saturatedFatG != null
                    ? `${summary.totals.saturatedFatG}g`
                    : "Not available"}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Dietary Fiber</div>
                <div className="font-semibold text-slate-900">
                  {summary.totals.fiberG != null
                    ? `${summary.totals.fiberG}g`
                    : "Not available"}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Sugar</div>
                <div className="font-semibold text-slate-900">
                  {summary.totals.sugarG != null
                    ? `${summary.totals.sugarG}g`
                    : "Not available"}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Sodium</div>
                <div className="font-semibold text-slate-900">
                  {summary.totals.sodiumMg != null
                    ? `${summary.totals.sodiumMg}mg`
                    : "Not available"}
                </div>
              </div>
            </div>
          )}

          {compact && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-600 tabular-nums">
              <span>
                Sat Fat:{" "}
                {summary.totals.saturatedFatG != null
                  ? `${summary.totals.saturatedFatG}g`
                  : "N/A"}
              </span>
              <span>
                Fiber:{" "}
                {summary.totals.fiberG != null
                  ? `${summary.totals.fiberG}g`
                  : "N/A"}
              </span>
              <span>
                Sugar:{" "}
                {summary.totals.sugarG != null
                  ? `${summary.totals.sugarG}g`
                  : "N/A"}
              </span>
              <span>
                Sodium:{" "}
                {summary.totals.sodiumMg != null
                  ? `${summary.totals.sodiumMg}mg`
                  : "N/A"}
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function DishNutritionDetails({
  nutrition,
  quantity = 1,
}: {
  nutrition: UiNutritionInfo | null | undefined;
  quantity?: number;
}) {
  if (!nutrition || !nutrition.available) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
        Nutrition information unavailable.
      </div>
    );
  }

  const verificationBadge = nutrition.isVerified ? "VERIFIED" : "ESTIMATED";
  const nutrientRows: Array<{ label: string; value: string }> = [
    {
      label: "Calories (kcal)",
      value: nutrition.calories != null ? `${nutrition.calories} kcal` : "N/A",
    },
    {
      label: "Protein (g)",
      value: nutrition.proteinG != null ? `${nutrition.proteinG} g` : "N/A",
    },
    {
      label: "Carbohydrates (g)",
      value: nutrition.carbsG != null ? `${nutrition.carbsG} g` : "N/A",
    },
    {
      label: "Total Fat (g)",
      value: nutrition.fatG != null ? `${nutrition.fatG} g` : "N/A",
    },
    {
      label: "Saturated Fat (g)",
      value:
        nutrition.saturatedFatG != null ? `${nutrition.saturatedFatG} g` : "N/A",
    },
    {
      label: "Dietary Fiber (g)",
      value: nutrition.fiberG != null ? `${nutrition.fiberG} g` : "N/A",
    },
    {
      label: "Sugar (g)",
      value: nutrition.sugarG != null ? `${nutrition.sugarG} g` : "N/A",
    },
    {
      label: "Sodium (mg)",
      value: nutrition.sodiumMg != null ? `${nutrition.sodiumMg} mg` : "N/A",
    },
  ];

  return (
    <div
      className={`rounded-xl border p-3 text-xs space-y-2.5 ${
        nutrition.isVerified
          ? "border-emerald-200 bg-emerald-50/50"
          : "border-amber-200 bg-amber-50/50"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/70 pb-2">
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
            nutrition.isVerified
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {verificationBadge}
        </span>
        <span className="text-[11px] font-medium text-slate-600">
          Serving Size:{" "}
          {nutrition.servingSize ?? nutrition.measurementUnit ?? "per serving"}
          {quantity > 1 ? ` · ×${quantity} in order` : ""}
        </span>
      </div>

      <dl
        className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:gap-x-4"
        aria-label="Nutrient values"
      >
        {nutrientRows.map((row) => (
          <div
            key={row.label}
            className="min-w-0 rounded-lg bg-white/80 px-2.5 py-2 ring-1 ring-slate-200/60"
          >
            <dt className="truncate text-[11px] font-medium text-slate-500">
              {row.label}
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
