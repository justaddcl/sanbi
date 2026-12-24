import { execFileSync } from "node:child_process";

import { shaSchema } from "./schemas";

/** Runs git with these arguments and returns what it prints. */
export type RunGit = (args: string[]) => string;

const GIT_TIMEOUT_MS = 30_000;

/** Runs git in the given folder. Never goes through a shell. */
export const createRunGit =
  (directory: string): RunGit =>
  (args) =>
    execFileSync("git", ["-C", directory, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: GIT_TIMEOUT_MS,
    });

/** Where a local change could alter what this command does. */
const COMMAND_PATHS = ["src/scripts/", "package.json", "pnpm-lock.yaml"];

export const readCheckout = (run: RunGit) => ({
  head: shaSchema.parse(run(["rev-parse", "HEAD"]).trim()),
  /** Uncommitted and untracked files, as git status lists them. */
  changes: run([
    "status",
    "--porcelain",
    "--untracked-files=all",
    "--",
    // From the top of the repository, whichever folder git runs in.
    ...COMMAND_PATHS.map((path) => `:(top)${path}`),
  ])
    .split("\n")
    .filter(Boolean),
});

export type Checkout = ReturnType<typeof readCheckout>;
