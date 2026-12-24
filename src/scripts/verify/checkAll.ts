import path from "node:path";
import { z } from "zod";

import { type buildReport } from "./report";

type FeatureOutcome = {
  feature: string;
  result: ReturnType<typeof buildReport>["result"];
  seconds: number;
  /** Why there is no report to read. */
  note?: string;
};

/** Every file in the feature map directory, except its index, is a feature. */
export const listFeatureSlugs = (files: string[]) =>
  files
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .map((file) => path.basename(file, ".md"))
    .sort();

/** CircleCI numbers the containers of a parallel job. Elsewhere there is one. */
const shardSchema = z
  .object({
    CIRCLE_NODE_INDEX: z.coerce.number().int().min(0).default(0),
    CIRCLE_NODE_TOTAL: z.coerce.number().int().min(1).default(1),
  })
  .refine((shard) => shard.CIRCLE_NODE_INDEX < shard.CIRCLE_NODE_TOTAL);

/**
 * The features this container checks. Each feature goes to exactly one
 * container, heaviest first, so that they finish at about the same time.
 */
export const selectShard = (
  weights: Record<string, number>,
  env: Record<string, string | undefined>,
) => {
  const { CIRCLE_NODE_INDEX: index, CIRCLE_NODE_TOTAL: total } =
    shardSchema.parse(env);
  const shards = Array.from({ length: total }, () => ({
    weight: 0,
    features: [] as string[],
  }));
  const heaviestFirst = Object.entries(weights).sort(
    ([first, a], [second, b]) => b - a || first.localeCompare(second),
  );
  for (const [feature, weight] of heaviestFirst) {
    const lightest = shards.reduce((best, shard) =>
      shard.weight < best.weight ? shard : best,
    );
    lightest.features.push(feature);
    lightest.weight += weight;
  }
  return shards[index]!.features.sort();
};

/** Checks each feature in turn, so that one failure does not hide the rest. */
export const checkEachFeature = async (
  features: string[],
  check: (feature: string) => Promise<FeatureOutcome["result"]>,
  signal: AbortSignal,
): Promise<FeatureOutcome[]> => {
  // Nothing to check must never read as everything being verified.
  if (features.length === 0) {
    throw new Error("No mapped features were found.");
  }
  const outcomes: FeatureOutcome[] = [];
  for (const feature of features) {
    const startedAt = Date.now();
    const finish = (outcome: Pick<FeatureOutcome, "result" | "note">): void => {
      const seconds = Math.round((Date.now() - startedAt) / 1_000);
      outcomes.push({ feature, seconds, ...outcome });
    };
    try {
      finish({ result: await check(feature) });
    } catch (error) {
      signal.throwIfAborted();
      const note = error instanceof Error ? error.message : "The check failed.";
      console.error(note);
      finish({ result: "FAILED", note });
    }
  }
  return outcomes;
};

export const formatSummary = (outcomes: FeatureOutcome[]) => {
  const verified = outcomes.filter(({ result }) => result === "VERIFIED");
  return [
    "",
    `Summary: ${verified.length} of ${outcomes.length} features verified`,
    ...outcomes.map(
      ({ feature, result, seconds, note }) =>
        `  ${result.padEnd("INCOMPLETE".length)}  ${feature} (${seconds}s)${note ? ` ${note}` : ""}`,
    ),
  ].join("\n");
};
