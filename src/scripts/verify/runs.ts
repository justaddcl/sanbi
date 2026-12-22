import { execFileSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import {
  link,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

export const RUNS_DIRECTORY = ".e2e-runs";
export const VERIFY_RUN_KIND = "verify";

const BROWSER_COMMAND_STOP_TIMEOUT_MS = 10_000;
const BROWSER_COMMAND_POLL_INTERVAL_MS = 100;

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
  /** Host and port of the Postgres that holds the database. */
  databaseServer: z.string().optional(),
  supervisor: processIdentitySchema,
  app: processIdentitySchema.optional(),
  url: z.url().optional(),
  finishedAt: z.string().optional(),
  created: z.boolean().optional(),
  databaseRemoved: z.boolean().optional(),
  privateOutputRemains: z.boolean().optional(),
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

/** True until the app, its database and its sign-in are all gone. */
export const needsCleanup = (run: VerifyRun) =>
  !run.finishedAt ||
  run.privateOutputRemains === true ||
  (run.created === true && !run.databaseRemoved);

/** Verification runs in this worktree that have not been cleaned up. */
export const findUnfinishedRuns = async (): Promise<VerifyRun[]> => {
  if (!existsSync(RUNS_DIRECTORY)) {
    return [];
  }
  const runs = await Promise.all(
    (await readdir(RUNS_DIRECTORY)).map(readVerifyRun),
  );
  return runs.filter(
    (run): run is VerifyRun => run !== undefined && needsCleanup(run),
  );
};

/** Replaces run.json in one step, so a kill cannot leave half a record. */
export const writeRunFile = async (directory: string, record: object) => {
  const draft = path.join(directory, "run.json.draft");
  await writeFile(draft, JSON.stringify(record, null, 2) + "\n");
  await rename(draft, path.join(directory, "run.json"));
};

export const recordVerifyRun = async (run: VerifyRun, status: object) => {
  const current = await readRunFile(run.directory);
  await writeRunFile(run.directory, { ...(current as object), ...status });
};

const getBrowserLockFile = (runDirectory: string) =>
  path.join(runDirectory, "browser.lock");

/** Creates the lock with its content in one step, or returns false. */
const tryBrowserLock = async (runDirectory: string) => {
  const draft = path.join(runDirectory, `browser.lock.${process.pid}`);
  await writeFile(draft, JSON.stringify(getProcessIdentity(process.pid)));
  try {
    await link(draft, getBrowserLockFile(runDirectory));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return false;
    }
    throw error;
  } finally {
    await rm(draft, { force: true });
  }
};

const readProcessFile = async (file: string) => {
  try {
    return processIdentitySchema.parse(
      JSON.parse(await readFile(file, "utf8")),
    );
  } catch {
    return undefined;
  }
};

const readBrowserLock = (runDirectory: string) =>
  readProcessFile(getBrowserLockFile(runDirectory));

const getBrowserProcessFile = (runDirectory: string) =>
  path.join(runDirectory, "browser-process.json");

/** Remembers the Playwright process, which outlives a force-killed command. */
export const recordBrowserProcess = (runDirectory: string, pid: number) => {
  writeFileSync(
    getBrowserProcessFile(runDirectory),
    JSON.stringify(getProcessIdentity(pid) ?? null),
  );
};

/**
 * Lets one command at a time write browser output for a run. Journeys also
 * reset the database, so two at once would break each other. The lock lasts
 * until this process exits, which is after its Playwright children have.
 */
export const holdBrowserLock = async (runDirectory: string) => {
  if (!(await tryBrowserLock(runDirectory))) {
    throw new Error(
      isSameProcessRunning(await readBrowserLock(runDirectory))
        ? "Another check is using this app. Wait for it to finish."
        : "An earlier check was killed, or this app is stopping. Run pnpm verify:sanbi stop, then start again.",
    );
  }
  process.once("exit", () => {
    rmSync(getBrowserProcessFile(runDirectory), { force: true });
    rmSync(getBrowserLockFile(runDirectory), { force: true });
  });
};

/**
 * Stops any check or sign-in that is using the run, then takes its lock for
 * good, so that nothing can write session files after they are deleted.
 */
export const closeBrowserAccess = async (runDirectory: string) => {
  const deadline = Date.now() + BROWSER_COMMAND_STOP_TIMEOUT_MS;
  let signalled = false;
  while (!(await tryBrowserLock(runDirectory))) {
    const holder = await readBrowserLock(runDirectory);
    if (!isSameProcessRunning(holder)) {
      await rm(getBrowserLockFile(runDirectory), { force: true });
      continue;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Process ${holder?.pid} is still using this run, so its sign-in was kept. Run pnpm verify:sanbi stop again.`,
      );
    }
    if (holder && !signalled) {
      process.kill(holder.pid, "SIGTERM");
      signalled = true;
    }
    await delay(BROWSER_COMMAND_POLL_INTERVAL_MS);
  }
  // Still running only if the command that started it was force-killed.
  const browser = await readProcessFile(getBrowserProcessFile(runDirectory));
  if (browser && isSameProcessRunning(browser)) {
    process.kill(-browser.pid, "SIGKILL");
  }
};
