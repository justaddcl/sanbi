import { parseArgs } from "node:util";

import { type MergeOptions } from "./merge";

export const USAGE = `Usage:
  pnpm merge:sanbi <pr> --risk low --blast-radius low [--breaks-confirmed "<what was broken and that it reported FAILED>"] [--dry-run]
  pnpm merge:sanbi --check-main

The --breaks-confirmed text is posted on the public pull request.`;

export type Command =
  | { kind: "check-main" }
  | { kind: "merge"; options: MergeOptions };

export const parseCommand = (args: string[]): Command => {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      "check-main": { type: "boolean" },
      "dry-run": { type: "boolean" },
      risk: { type: "string" },
      "blast-radius": { type: "string" },
      "breaks-confirmed": { type: "string" },
    },
  });
  if (values["check-main"]) {
    if (positionals.length > 0 || Object.keys(values).length > 1) {
      throw new Error("--check-main takes nothing else.");
    }
    return { kind: "check-main" };
  }
  const [pullRequest, ...rest] = positionals;
  const number = Number(pullRequest);
  if (
    rest.length > 0 ||
    !/^[1-9][0-9]*$/.test(pullRequest ?? "") ||
    !Number.isSafeInteger(number)
  ) {
    throw new Error("Give one pull request number, a positive integer.");
  }
  return {
    kind: "merge",
    options: {
      number,
      dryRun: values["dry-run"] ?? false,
      risk: values.risk,
      blastRadius: values["blast-radius"],
      breaksConfirmed: values["breaks-confirmed"],
    },
  };
};
