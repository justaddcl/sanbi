import { parseArgs } from "node:util";

import { type MergeOptions } from "./merge";

export const USAGE = `Usage:
  pnpm merge:sanbi <pr> --reviewed <commit> --risk low --blast-radius low [--breaks-confirmed "<what was broken and that it reported FAILED>"] [--dry-run]
  pnpm merge:sanbi --check-main

Run it from an up to date checkout of main.
--reviewed is the full ID of the commit whose diff you read and rated.
--breaks-confirmed is one line of at most 300 characters in your own words,
never pasted output. It is posted on the public pull request.
--check-main exits 0 for healthy, 1 for broken, 2 for waiting and 3 when it
cannot be read. Do not add -s to pnpm, which turns every failure into 1.`;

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
      reviewed: { type: "string" },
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
      reviewed: values.reviewed,
      risk: values.risk,
      blastRadius: values["blast-radius"],
      breaksConfirmed: values["breaks-confirmed"],
    },
  };
};
