import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AuthenticatedUser } from "./auth";
import { prisma } from "./db";
import { DomainError } from "./errors";
import type { NutritionAggregateSummary } from "./nutrition-service";

export const DailyNutritionGoalsSchema = z.object({
  dailyCalorieGoal: z.number().int().min(400).max(10000).nullable().optional(),
  dailyProteinGoal: z.number().int().min(10).max(500).nullable().optional(),
  dailyCarbsGoal: z.number().int().min(10).max(1500).nullable().optional(),
  dailyFatGoal: z.number().int().min(5).max(500).nullable().optional(),
  dailyFiberGoal: z.number().int().min(1).max(200).nullable().optional(),
  dailySodiumGoal: z.number().int().min(100).max(15000).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
});

export const ManualMealLogSchema = z.object({
  mealName: z.string().trim().min(1).max(140),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snacks"]).optional(),
  servingSize: z.string().trim().max(80).optional(),
  consumedAt: z.string().datetime().optional(),
  caloriesKcal: z.number().min(0).max(6000).nullable().optional(),
  proteinGrams: z.number().min(0).max(500).nullable().optional(),
  carbohydrateGrams: z.number().min(0).max(1000).nullable().optional(),
  fatGrams: z.number().min(0).max(400).nullable().optional(),
  saturatedFatGrams: z.number().min(0).max(300).nullable().optional(),
  fiberGrams: z.number().min(0).max(200).nullable().optional(),
  sugarGrams: z.number().min(0).max(500).nullable().optional(),
  sodiumMg: z.number().min(0).max(15000).nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

function toDec(v: number | null | undefined): Prisma.Decimal | null {
  if (v === null || v === undefined) return null;
  return new Prisma.Decimal(v.toFixed(2));
}

function toNum(v: Prisma.Decimal | number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function validateTimeZoneOrDefault(tz?: string | null): string {
  const candidate = tz?.trim() || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Kolkata";
  }
}

/**
 * Formats an instant as YYYY-MM-DD in the given IANA timezone.
 */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Computes timezone offset in milliseconds (local - UTC) at a given UTC instant.
 */
function getTimeZoneOffsetMs(utcInstant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(utcInstant);
  const val = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hour = val("hour") === 24 ? 0 : val("hour");
  const asUtc = Date.UTC(
    val("year"),
    val("month") - 1,
    val("day"),
    hour,
    val("minute"),
    val("second")
  );
  // Compare truncated-to-second UTC instant to eliminate sub-second drift
  const truncatedUtc = Math.floor(utcInstant.getTime() / 1000) * 1000;
  return asUtc - truncatedUtc;
}

/**
 * Converts a local calendar date `YYYY-MM-DD` in `timeZone` into exact [startUtc, endUtc).
 */
export function getLocalDayRange(
  dateStr?: string | null,
  rawTimeZone?: string | null,
  now: Date = new Date()
): { localDate: string; timeZone: string; startUtc: Date; endUtc: Date } {
  const timeZone = validateTimeZoneOrDefault(rawTimeZone);
  const localDate =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
      ? dateStr.trim()
      : formatDateInTimeZone(now, timeZone);

  const [y, m, d] = localDate.split("-").map(Number);
  const midnightGuessUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const offsetStart = getTimeZoneOffsetMs(midnightGuessUtc, timeZone);
  let startMs = midnightGuessUtc.getTime() - offsetStart;
  // Re-evaluate once in case the local midnight crosses a DST boundary
  const offsetVerified = getTimeZoneOffsetMs(new Date(startMs), timeZone);
  if (offsetVerified !== offsetStart) {
    startMs = midnightGuessUtc.getTime() - offsetVerified;
  }

  const nextMidnightGuessUtc = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0));
  const offsetEnd = getTimeZoneOffsetMs(nextMidnightGuessUtc, timeZone);
  let endMs = nextMidnightGuessUtc.getTime() - offsetEnd;
  const offsetEndVerified = getTimeZoneOffsetMs(new Date(endMs), timeZone);
  if (offsetEndVerified !== offsetEnd) {
    endMs = nextMidnightGuessUtc.getTime() - offsetEndVerified;
  }

  return {
    localDate,
    timeZone,
    startUtc: new Date(startMs),
    endUtc: new Date(endMs),
  };
}

export interface DailyMetricProgress {
  consumed: number | null;
  goal: number | null;
  remaining: number | null;
  exceededBy: number | null;
  progressPct: number | null;
}

export interface DailyIntakeEntry {
  id: string;
  sourceType: "TWIGGY_ORDER" | "MANUAL";
  title: string;
  subtitle: string;
  mealType: string | null;
  timestamp: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
}

function buildProgress(
  consumed: number | null,
  goal: number | null
): DailyMetricProgress {
  if (goal == null) {
    return {
      consumed,
      goal: null,
      remaining: null,
      exceededBy: null,
      progressPct: null,
    };
  }
  const actual = consumed ?? 0;
  return {
    consumed,
    goal,
    remaining: round2(Math.max(0, goal - actual)),
    exceededBy: actual > goal ? round2(actual - goal) : 0,
    progressPct: Math.min(100, Math.round((actual / goal) * 100)),
  };
}

export async function getTodayNutritionSummary(
  user: AuthenticatedUser,
  options: { date?: string; timeZone?: string; now?: Date } = {}
) {
  const effectiveTz = validateTimeZoneOrDefault(
    options.timeZone ?? user.preferences?.timezone
  );
  const { localDate, timeZone, startUtc, endUtc } = getLocalDayRange(
    options.date,
    effectiveTz,
    options.now
  );

  const [orders, manualLogs, prefs] = await Promise.all([
    prisma.order.findMany({
      where: {
        userId: user.id,
        status: { not: "CANCELLED" },
        createdAt: { gte: startUtc, lt: endUtc },
      },
      include: {
        restaurant: true,
        items: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.dailyMealLog.findMany({
      where: {
        userId: user.id,
        consumedAt: { gte: startUtc, lt: endUtc },
      },
      orderBy: { consumedAt: "desc" },
    }),
    prisma.userPreference.findUnique({
      where: { userId: user.id },
      select: {
        dailyCalorieGoal: true,
        dailyProteinGoal: true,
        dailyCarbsGoal: true,
        dailyFatGoal: true,
        dailyFiberGoal: true,
        dailySodiumGoal: true,
        timezone: true,
      },
    }),
  ]);

  const totals = {
    calories: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    saturatedFatG: 0,
    fiberG: 0,
    sugarG: 0,
    sodiumMg: 0,
  };
  const hasVal = {
    calories: false,
    proteinG: false,
    carbsG: false,
    fatG: false,
    saturatedFatG: false,
    fiberG: false,
    sugarG: false,
    sodiumMg: false,
  };

  const entries: DailyIntakeEntry[] = [];

  for (const ord of orders) {
    const summary = ord.nutritionSummaryJson as unknown as
      | NutritionAggregateSummary
      | null;
    const t = summary?.totals;
    if (t) {
      if (t.calories != null) {
        hasVal.calories = true;
        totals.calories += t.calories;
      }
      if (t.proteinG != null) {
        hasVal.proteinG = true;
        totals.proteinG += t.proteinG;
      }
      if (t.carbsG != null) {
        hasVal.carbsG = true;
        totals.carbsG += t.carbsG;
      }
      if (t.fatG != null) {
        hasVal.fatG = true;
        totals.fatG += t.fatG;
      }
      if (t.saturatedFatG != null) {
        hasVal.saturatedFatG = true;
        totals.saturatedFatG += t.saturatedFatG;
      }
      if (t.fiberG != null) {
        hasVal.fiberG = true;
        totals.fiberG += t.fiberG;
      }
      if (t.sugarG != null) {
        hasVal.sugarG = true;
        totals.sugarG += t.sugarG;
      }
      if (t.sodiumMg != null) {
        hasVal.sodiumMg = true;
        totals.sodiumMg += t.sodiumMg;
      }
    }

    entries.push({
      id: ord.id,
      sourceType: "TWIGGY_ORDER",
      title: `${ord.restaurant.name} (${ord.orderNumber})`,
      subtitle: ord.items.map((i) => `${i.quantity}× ${i.dishName}`).join(", "),
      mealType: null,
      timestamp: ord.createdAt.toISOString(),
      calories: t?.calories ?? null,
      proteinG: t?.proteinG ?? null,
      carbsG: t?.carbsG ?? null,
      fatG: t?.fatG ?? null,
      fiberG: t?.fiberG ?? null,
      sugarG: t?.sugarG ?? null,
      sodiumMg: t?.sodiumMg ?? null,
    });
  }

  for (const log of manualLogs) {
    const cal = toNum(log.caloriesKcal);
    const pro = toNum(log.proteinGrams);
    const carb = toNum(log.carbohydrateGrams);
    const fat = toNum(log.fatGrams);
    const sat = toNum(log.saturatedFatGrams);
    const fib = toNum(log.fiberGrams);
    const sug = toNum(log.sugarGrams);
    const na = toNum(log.sodiumMg);

    if (cal != null) {
      hasVal.calories = true;
      totals.calories += cal;
    }
    if (pro != null) {
      hasVal.proteinG = true;
      totals.proteinG += pro;
    }
    if (carb != null) {
      hasVal.carbsG = true;
      totals.carbsG += carb;
    }
    if (fat != null) {
      hasVal.fatG = true;
      totals.fatG += fat;
    }
    if (sat != null) {
      hasVal.saturatedFatG = true;
      totals.saturatedFatG += sat;
    }
    if (fib != null) {
      hasVal.fiberG = true;
      totals.fiberG += fib;
    }
    if (sug != null) {
      hasVal.sugarG = true;
      totals.sugarG += sug;
    }
    if (na != null) {
      hasVal.sodiumMg = true;
      totals.sodiumMg += na;
    }

    entries.push({
      id: log.id,
      sourceType: "MANUAL",
      title: log.mealName,
      subtitle: [
        "Logged manually",
        log.servingSize,
        log.notes,
      ]
        .filter(Boolean)
        .join(" · "),
      mealType: log.mealType,
      timestamp: log.consumedAt.toISOString(),
      calories: cal,
      proteinG: pro,
      carbsG: carb,
      fatG: fat,
      fiberG: fib,
      sugarG: sug,
      sodiumMg: na,
    });
  }

  entries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const consumedTotals = {
    calories: hasVal.calories ? Math.round(totals.calories) : null,
    proteinG: hasVal.proteinG ? round2(totals.proteinG) : null,
    carbsG: hasVal.carbsG ? round2(totals.carbsG) : null,
    fatG: hasVal.fatG ? round2(totals.fatG) : null,
    saturatedFatG: hasVal.saturatedFatG ? round2(totals.saturatedFatG) : null,
    fiberG: hasVal.fiberG ? round2(totals.fiberG) : null,
    sugarG: hasVal.sugarG ? round2(totals.sugarG) : null,
    sodiumMg: hasVal.sodiumMg ? round2(totals.sodiumMg) : null,
  };

  const goals = {
    dailyCalorieGoal: prefs?.dailyCalorieGoal ?? null,
    dailyProteinGoal: prefs?.dailyProteinGoal ?? null,
    dailyCarbsGoal: prefs?.dailyCarbsGoal ?? null,
    dailyFatGoal: prefs?.dailyFatGoal ?? null,
    dailyFiberGoal: prefs?.dailyFiberGoal ?? null,
    dailySodiumGoal: prefs?.dailySodiumGoal ?? null,
    timezone: timeZone,
  };

  return {
    localDate,
    timeZone,
    completedOrderCount: orders.length,
    manualMealCount: manualLogs.length,
    consumed: consumedTotals,
    goals,
    progress: {
      calories: buildProgress(consumedTotals.calories, goals.dailyCalorieGoal),
      proteinG: buildProgress(consumedTotals.proteinG, goals.dailyProteinGoal),
      carbsG: buildProgress(consumedTotals.carbsG, goals.dailyCarbsGoal),
      fatG: buildProgress(consumedTotals.fatG, goals.dailyFatGoal),
      fiberG: buildProgress(consumedTotals.fiberG, goals.dailyFiberGoal),
      sodiumMg: buildProgress(consumedTotals.sodiumMg, goals.dailySodiumGoal),
    },
    entries,
  };
}

export async function updateDailyNutritionGoals(
  userId: string,
  rawInput: unknown
) {
  const parsed = DailyNutritionGoalsSchema.parse(rawInput);
  const tz =
    parsed.timezone !== undefined
      ? validateTimeZoneOrDefault(parsed.timezone)
      : undefined;

  const updated = await prisma.userPreference.upsert({
    where: { userId },
    update: {
      ...(parsed.dailyCalorieGoal !== undefined
        ? { dailyCalorieGoal: parsed.dailyCalorieGoal }
        : {}),
      ...(parsed.dailyProteinGoal !== undefined
        ? { dailyProteinGoal: parsed.dailyProteinGoal }
        : {}),
      ...(parsed.dailyCarbsGoal !== undefined
        ? { dailyCarbsGoal: parsed.dailyCarbsGoal }
        : {}),
      ...(parsed.dailyFatGoal !== undefined
        ? { dailyFatGoal: parsed.dailyFatGoal }
        : {}),
      ...(parsed.dailyFiberGoal !== undefined
        ? { dailyFiberGoal: parsed.dailyFiberGoal }
        : {}),
      ...(parsed.dailySodiumGoal !== undefined
        ? { dailySodiumGoal: parsed.dailySodiumGoal }
        : {}),
      ...(tz !== undefined ? { timezone: tz } : {}),
    },
    create: {
      userId,
      dailyCalorieGoal: parsed.dailyCalorieGoal ?? null,
      dailyProteinGoal: parsed.dailyProteinGoal ?? null,
      dailyCarbsGoal: parsed.dailyCarbsGoal ?? null,
      dailyFatGoal: parsed.dailyFatGoal ?? null,
      dailyFiberGoal: parsed.dailyFiberGoal ?? null,
      dailySodiumGoal: parsed.dailySodiumGoal ?? null,
      timezone: tz ?? "Asia/Kolkata",
    },
    select: {
      dailyCalorieGoal: true,
      dailyProteinGoal: true,
      dailyCarbsGoal: true,
      dailyFatGoal: true,
      dailyFiberGoal: true,
      dailySodiumGoal: true,
      timezone: true,
    },
  });

  return updated;
}

export async function addManualMealLog(
  user: AuthenticatedUser,
  rawInput: unknown
) {
  const parsed = ManualMealLogSchema.parse(rawInput);
  const hasAnyMetric =
    parsed.caloriesKcal != null ||
    parsed.proteinGrams != null ||
    parsed.carbohydrateGrams != null ||
    parsed.fatGrams != null ||
    parsed.saturatedFatGrams != null ||
    parsed.fiberGrams != null ||
    parsed.sugarGrams != null ||
    parsed.sodiumMg != null;

  if (!hasAnyMetric) {
    throw new DomainError(
      "EMPTY_MEAL_METRICS",
      "Provide at least one measured nutritional value when logging a manual meal.",
      400
    );
  }

  const created = await prisma.dailyMealLog.create({
    data: {
      userId: user.id,
      mealName: parsed.mealName,
      mealType: parsed.mealType ?? null,
      consumedAt: parsed.consumedAt ? new Date(parsed.consumedAt) : new Date(),
      servingSize: parsed.servingSize ?? null,
      caloriesKcal: toDec(parsed.caloriesKcal),
      proteinGrams: toDec(parsed.proteinGrams),
      carbohydrateGrams: toDec(parsed.carbohydrateGrams),
      fatGrams: toDec(parsed.fatGrams),
      saturatedFatGrams: toDec(parsed.saturatedFatGrams),
      fiberGrams: toDec(parsed.fiberGrams),
      sugarGrams: toDec(parsed.sugarGrams),
      sodiumMg: toDec(parsed.sodiumMg),
      sourceType: "MANUAL",
      notes: parsed.notes ?? null,
    },
  });

  return {
    id: created.id,
    mealName: created.mealName,
    sourceType: created.sourceType,
    consumedAt: created.consumedAt.toISOString(),
  };
}

export async function deleteManualMealLog(userId: string, logId: string) {
  const existing = await prisma.dailyMealLog.findUnique({
    where: { id: logId },
    select: { id: true, userId: true },
  });
  if (!existing) {
    throw new DomainError("LOG_NOT_FOUND", "Manual meal log not found", 404);
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "Cannot delete another user's meal log",
      403
    );
  }

  await prisma.dailyMealLog.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}
