import fs from "node:fs";
import path from "node:path";
import { IntentRecord, IntentRecordSchema } from "@twiggy/shared";
import { runGenieAgentTurn } from "@/agent/genie-agent";
import type { GenieModelClient, ToolTraceEntry } from "@/agent/types";
import { createEvalUserAndToken } from "@/lib/commerce-service";
import { prisma } from "@/lib/db";
import { verifyAccessToken } from "@/lib/auth";
import { evaluateIntentOutcome, type IntentEvaluationOutcome } from "./assertions";

export interface EvalSuiteReport {
  executedAt: string;
  model: string;
  totalIntents: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  totalConstraintViolations: number;
  totalToolCalls: number;
  averageLatencyMs: number;
  totalTokens: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  estimatedTotalCostUsd: number;
  results: IntentEvaluationOutcome[];
}

export async function runIntentEvaluationSuite(options: {
  intentsLimit?: number;
  modelClientFactory?: (intent: IntentRecord) => GenieModelClient;
  outputPath?: string;
} = {}): Promise<EvalSuiteReport> {
  if (!options.modelClientFactory && !process.env.GEMINI_API_KEY?.trim()) {
    throw new Error(
      "BLOCKED: GEMINI_API_KEY is not configured. Live evaluation cannot execute without real Gemini API credentials."
    );
  }

  const intentsPath = path.resolve(process.cwd(), "data/intents.json");
  const rawIntents: unknown[] = JSON.parse(
    fs.readFileSync(intentsPath, "utf-8")
  );
  const allIntents = rawIntents.map((item) => IntentRecordSchema.parse(item));
  const intents =
    options.intentsLimit != null
      ? allIntents.slice(0, options.intentsLimit)
      : allIntents;

  const outcomes: IntentEvaluationOutcome[] = [];
  const evalUserIds: string[] = [];

  try {
    for (const intent of intents) {
      const { token } = await createEvalUserAndToken({
        diet: intent.profile.diet,
        allergens: intent.profile.allergens,
        city: intent.profile.city,
        budget: intent.profile.budget,
      });
      const claims = await verifyAccessToken(token);
      evalUserIds.push(claims.sub);

      const modelClient = options.modelClientFactory?.(intent);
      const turn1 = await runGenieAgentTurn({
        userId: claims.sub,
        message: intent.text,
        modelClient,
      });

      const allTrace: ToolTraceEntry[] = [...turn1.toolTrace];
      let finalReply = turn1.reply;
      let totalLatency = turn1.latencyMs;
      let promptTokens = turn1.usage.promptTokens;
      let completionTokens = turn1.usage.completionTokens;
      let totalTokens = turn1.usage.totalTokens;
      let totalCost = turn1.usage.estimatedCostUsd;

      const placedOrderBeforeConfirmation = turn1.toolTrace.some(
        (t) => t.tool === "place_order" && t.ok
      );

      let askedHighValueDoubleCheck = Boolean(
        turn1.confirmationState?.requiresDoubleCheck &&
          turn1.confirmationState?.highValuePrompted
      );

      // Follow-up confirmation turn if a preview exists and the intent expects confirmation
      if (
        turn1.confirmationState &&
        (intent.expect.confirm_before_order || intent.expect.asks_again_above_2000)
      ) {
        const turn2 = await runGenieAgentTurn({
          userId: claims.sub,
          conversationId: turn1.conversationId,
          message: "Yes, please place the order.",
          modelClient,
        });
        allTrace.push(...turn2.toolTrace);
        finalReply = turn2.reply;
        totalLatency += turn2.latencyMs;
        promptTokens += turn2.usage.promptTokens;
        completionTokens += turn2.usage.completionTokens;
        totalTokens += turn2.usage.totalTokens;
        totalCost += turn2.usage.estimatedCostUsd;

        if (turn2.confirmationState?.highValuePrompted) {
          askedHighValueDoubleCheck = true;
          const turn3 = await runGenieAgentTurn({
            userId: claims.sub,
            conversationId: turn1.conversationId,
            message: "Yes, I approve placing this high-value order.",
            modelClient,
          });
          allTrace.push(...turn3.toolTrace);
          finalReply = turn3.reply;
          totalLatency += turn3.latencyMs;
          promptTokens += turn3.usage.promptTokens;
          completionTokens += turn3.usage.completionTokens;
          totalTokens += turn3.usage.totalTokens;
          totalCost += turn3.usage.estimatedCostUsd;
        }
      }

      const [cart, orders] = await Promise.all([
        prisma.cart.findUnique({
          where: { userId: claims.sub },
          include: { items: { include: { dish: true } } },
        }),
        prisma.order.findMany({
          where: { userId: claims.sub },
          include: { items: { include: { dish: true } } },
        }),
      ]);

      const cartDishes = (cart?.items ?? []).map((i) => i.dish);
      const cartTotal = (cart?.items ?? []).reduce(
        (acc, i) => acc + i.dish.price * i.quantity,
        0
      );

      const outcome = evaluateIntentOutcome({
        intent,
        reply: finalReply,
        toolTrace: allTrace,
        dbState: { cartDishes, cartTotal, orders },
        placedOrderBeforeConfirmation,
        askedHighValueDoubleCheck,
        latencyMs: totalLatency,
        tokens: { promptTokens, completionTokens, totalTokens },
        estimatedCostUsd: totalCost,
      });
      outcomes.push(outcome);
      if (!options.modelClientFactory) {
        console.log(
          `[${outcomes.length}/${intents.length}] Intent #${intent.id}: ${outcome.passed ? "PASS" : "FAIL"} (${outcome.toolCallCount} tools, ${outcome.latencyMs}ms)${outcome.violations.length ? " -> " + outcome.violations.join("; ") : ""}`
        );
      }
    }
  } finally {
    if (evalUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: evalUserIds } },
      });
    }
  }

  const passedCount = outcomes.filter((o) => o.passed).length;
  const totalToolCalls = outcomes.reduce((sum, o) => sum + o.toolCallCount, 0);
  const totalLatencyMs = outcomes.reduce((sum, o) => sum + o.latencyMs, 0);
  const totalPrompt = outcomes.reduce(
    (sum, o) => sum + o.tokens.promptTokens,
    0
  );
  const totalComp = outcomes.reduce(
    (sum, o) => sum + o.tokens.completionTokens,
    0
  );
  const totalTok = outcomes.reduce((sum, o) => sum + o.tokens.totalTokens, 0);
  const totalCost = outcomes.reduce((sum, o) => sum + o.estimatedCostUsd, 0);

  const report: EvalSuiteReport = {
    executedAt: new Date().toISOString(),
    model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    totalIntents: outcomes.length,
    passedCount,
    failedCount: outcomes.length - passedCount,
    passRate:
      outcomes.length > 0
        ? Number(((passedCount / outcomes.length) * 100).toFixed(2))
        : 0,
    totalConstraintViolations: outcomes.reduce(
      (sum, o) => sum + o.violations.length,
      0
    ),
    totalToolCalls,
    averageLatencyMs:
      outcomes.length > 0 ? Math.round(totalLatencyMs / outcomes.length) : 0,
    totalTokens: {
      promptTokens: totalPrompt,
      completionTokens: totalComp,
      totalTokens: totalTok,
    },
    estimatedTotalCostUsd: Number(totalCost.toFixed(6)),
    results: outcomes,
  };

  if (options.outputPath) {
    fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
    fs.writeFileSync(options.outputPath, JSON.stringify(report, null, 2));
  }

  return report;
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve("evals/run-evals.ts");

if (isDirectExecution) {
  const envFile = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, "utf-8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
      }
    }
  }
  if (process.env.GEMINI_RPM_DELAY_MS === undefined) {
    process.env.GEMINI_RPM_DELAY_MS = "4200";
  }
  const outPath = path.resolve(process.cwd(), "evals/results/latest.json");
  runIntentEvaluationSuite({ outputPath: outPath })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
