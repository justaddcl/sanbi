import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const RUNS_DIRECTORY = ".e2e-runs";
export const VERIFY_RUN_KIND = "verify";

const processIdentitySchema = z.object({
  pid: z.number().int().positive(),
  /** Start time from `ps`, so that a reused PID is never mistaken for ours. */
  startedAt: z.string().min(1),
});

export type ProcessIdentity = z.infer<typeof processIdentitySchema>;

const verifyRunSchema = z.object({
  kind: z.literal(VERIFY_RUN_KIND),
  commit: z.string(),
  dirty: z.boolean(),
  startedAt: z.string(),
  databaseName: z.string(),
  supervisor: processIdentitySchema,
  app: processIdentitySchema.optional(),
  url: z.url().optional(),
  finishedAt: z.string().optional(),
  databaseRemoved: z.boolean().optional(),
});

export type VerifyRun = z.infer<typeof verifyRunSchema> & {
  id: string;
  directory: string;
};

export const getProcessIdentity = (
  pid: number,
): ProcessIdentity | undefined => {
  try {
    const startedAt = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return startedAt ? { pid, startedAt } : undefined;
  } catch {
    return undefined;
  }
};

export const isSameProcessRunning = (identity: ProcessIdentity | undefined) =>
  !!identity &&
  getProcessIdentity(identity.pid)?.startedAt === identity.startedAt;

const readRunFile = async (directory: string): Promise<unknown> => {
  try {
    return JSON.parse(
      await readFile(path.join(directory, "run.json"), "utf8"),
    ) as unknown;
  } catch {
    return undefined;
  }
};

export const readVerifyRun = async (
  id: string,
): Promise<VerifyRun | undefined> => {
  const directory = path.resolve(RUNS_DIRECTORY, id);
  const run = verifyRunSchema.safeParse(await readRunFile(directory));
  // The database is always named after the run, so an edited run.json cannot
  // point a seed or a drop at another database.
  if (
    !run.success ||
    !/^[a-f0-9]{32}$/.test(id) ||
    run.data.databaseName !== `sanbi_e2e_${id}`
  ) {
    return undefined;
  }
  return { ...run.data, id, directory };
};

/** Verification runs in this worktree that have not been cleaned up. */
export const findUnfinishedRuns = async (): Promise<VerifyRun[]> => {
  if (!existsSync(RUNS_DIRECTORY)) {
    return [];
  }
  const runs = await Promise.all(
    (await readdir(RUNS_DIRECTORY)).map(readVerifyRun),
  );
  return runs.filter(
    (run): run is VerifyRun => run !== undefined && !run.finishedAt,
  );
};

export const recordVerifyRun = async (run: VerifyRun, status: object) => {
  const current = await readRunFile(run.directory);
  await writeFile(
    path.join(run.directory, "run.json"),
    JSON.stringify({ ...(current as object), ...status }, null, 2) + "\n",
  );
};
