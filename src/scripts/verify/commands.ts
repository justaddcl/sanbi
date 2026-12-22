import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

import {
  buildReport,
  journeyResultSchema,
  type MappedFeature,
  parseFeatureMap,
  type ViewportName,
  viewportNames,
  viewports,
} from "./report";
import {
  findUnfinishedRuns,
  getProcessIdentity,
  isSameProcessRunning,
  readVerifyRun,
  recordVerifyRun,
  VERIFY_RUN_KIND,
  type VerifyRun,
} from "./runs";

const SKILL_DIRECTORY = ".agents/skills/verify-sanbi";
const FEATURES_DIRECTORY = path.join(SKILL_DIRECTORY, "features");
const STOP_TIMEOUT_MS = 30_000;
const STOP_POLL_INTERVAL_MS = 250;
const SIGN_IN_CHECK_TIMEOUT_MS = 30_000;
const DATABASE_CONNECT_TIMEOUT_SECONDS = 5;

const USAGE = `Usage: pnpm verify:sanbi <command>

  start                         Start an isolated app and keep it open
  doctor                        Check that the running app is worth driving
  look <path> [viewport]        Open a page signed in and save what it shows
  check <feature> [viewport]    Prove a mapped feature and write a report
  sign-in                       Replace an expired sign-in
  stop [run id]                 Stop the app and drop its database

Viewport is --desktop or --mobile. Both are used by default.`;

type RunCommand = (args: string[], env: NodeJS.ProcessEnv) => Promise<number>;

type VerifyDependencies = {
  /** The checked loopback URL from .env.e2e. */
  database: URL;
  env: NodeJS.ProcessEnv;
  appEnv: (
    env: NodeJS.ProcessEnv,
    database: URL,
  ) => NodeJS.ProcessEnv & { SANBI_E2E_INSTANCE: string };
  matchesApp: (url: URL, instance: string) => Promise<boolean>;
  run: RunCommand;
  startManagedRun: (options: {
    details: object;
    whenReady: (
      env: NodeJS.ProcessEnv,
      url: URL,
      record: (status: object) => Promise<void>,
    ) => Promise<void>;
  }) => Promise<number>;
};

const signInArgs = ["playwright", "test", "--project=setup-auth-chromium"];

const getCommit = () =>
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

const getRunEnv = (
  run: VerifyRun,
  { database, env, appEnv }: VerifyDependencies,
) => {
  const target = new URL(database);
  target.pathname = `/${run.databaseName}`;
  const privateDirectory = path.join(run.directory, "private");
  return {
    ...appEnv(env, target),
    PLAYWRIGHT_BASE_URL: run.url,
    PLAYWRIGHT_SKIP_WEB_SERVER: "1",
    SANBI_E2E_OUTPUT_DIR: privateDirectory,
    SANBI_E2E_AUTH_FILE: path.join(
      privateDirectory,
      "auth",
      "chromium-user.json",
    ),
  };
};

const describeRun = (run: VerifyRun) =>
  `${run.id} (${isSameProcessRunning(run.supervisor) ? "running" : "crashed"}, started ${run.startedAt})`;

/** Finds the live app this worktree started, and proves it is that app. */
const requireLiveRun = async (dependencies: VerifyDependencies) => {
  const run = (await findUnfinishedRuns()).find(({ supervisor }) =>
    isSameProcessRunning(supervisor),
  );
  if (!run?.url) {
    throw new Error(
      run
        ? "The app is still starting. Wait for the ready message."
        : "No app is running for this worktree. Start one with pnpm verify:sanbi start.",
    );
  }
  const env = getRunEnv(run, dependencies);
  if (
    !(await dependencies.matchesApp(new URL(run.url), env.SANBI_E2E_INSTANCE))
  ) {
    throw new Error(
      `The app at ${run.url} is not answering as run ${run.id}. See ${path.relative(process.cwd(), run.directory)}/next.log.`,
    );
  }
  return { run, url: new URL(run.url), env };
};

const parseViewports = (args: string[]) => {
  const flags = args.filter((arg) => arg.startsWith("--"));
  const names = flags.map((flag) => {
    const name = viewportNames.find((viewport) => `--${viewport}` === flag);
    if (!name) {
      throw new Error(`Unknown option ${flag}.\n\n${USAGE}`);
    }
    return name;
  });
  return {
    selected: names.length > 0 ? names : viewportNames,
    positional: args.filter((arg) => !arg.startsWith("--")),
  };
};

const createEvidenceDirectory = async (run: VerifyRun, name: string) => {
  const time = new Date().toISOString().replace(/[:.]/g, "-");
  const directory = path.join(run.directory, "evidence", `${time}-${name}`);
  await mkdir(directory, { recursive: true });
  return directory;
};

const openSignedInPage = async (
  env: NodeJS.ProcessEnv,
  viewport: ViewportName,
) => {
  // Loaded here so that starting and stopping never depend on a browser.
  const { chromium } = await import("@playwright/test");
  const { collectRuntimeErrors, getViewportOptions } =
    await import("./browser");
  Object.assign(process.env, {
    E2E_CLERK_USER_EMAIL: env.E2E_CLERK_USER_EMAIL,
    E2E_CLERK_USER_ID: env.E2E_CLERK_USER_ID,
  });
  const browser = await chromium.launch();
  const context = await browser.newContext({
    ...getViewportOptions(viewport),
    baseURL: env.PLAYWRIGHT_BASE_URL,
    storageState: env.SANBI_E2E_AUTH_FILE,
  });
  const runtimeErrors = collectRuntimeErrors(context);
  return { browser, page: await context.newPage(), runtimeErrors };
};

const start = async ({ run, startManagedRun }: VerifyDependencies) => {
  const [unfinished] = await findUnfinishedRuns();
  if (unfinished) {
    throw new Error(
      `This worktree already has a verification run: ${describeRun(unfinished)}. Use it, or stop it with pnpm verify:sanbi stop.`,
    );
  }
  return startManagedRun({
    details: {
      kind: VERIFY_RUN_KIND,
      supervisor: getProcessIdentity(process.pid),
    },
    whenReady: async (env, url, record) => {
      console.log("Seeding the database and signing in...");
      if (await run(signInArgs, env)) {
        throw new Error("Could not seed the database and sign in.");
      }
      await record({ url: url.origin });
      console.log(
        [
          "",
          `Ready: ${url.origin}`,
          "Leave this command running. In another terminal, run pnpm verify:sanbi doctor.",
          "Stop with Ctrl+C or pnpm verify:sanbi stop.",
        ].join("\n"),
      );
    },
  });
};

const stop = async (
  args: string[],
  { database, env, appEnv, matchesApp }: VerifyDependencies,
) => {
  const requested = args[0] ? await readVerifyRun(args[0]) : undefined;
  if (args[0] && !requested) {
    throw new Error(`No verification run ${args[0]} in this worktree.`);
  }
  const unfinished = await findUnfinishedRuns();
  const targets = requested ? [requested] : unfinished;
  if (targets.length > 1) {
    throw new Error(
      `Choose one run to stop:\n${targets.map(describeRun).join("\n")}`,
    );
  }
  const [target] = targets;
  if (!target || target.finishedAt) {
    console.log("Nothing to stop.");
    return 0;
  }

  if (isSameProcessRunning(target.supervisor)) {
    process.kill(target.supervisor.pid, "SIGTERM");
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    let current: VerifyRun | undefined = target;
    while (!current?.finishedAt && Date.now() < deadline) {
      await delay(STOP_POLL_INTERVAL_MS);
      current = await readVerifyRun(target.id);
    }
    if (!current?.finishedAt || current.databaseRemoved === false) {
      throw new Error(
        `Run ${target.id} did not clean up fully. Its database is ${target.databaseName}.`,
      );
    }
  } else {
    // The supervisor was killed before it could clean up, so finish its work.
    if (target.app && isSameProcessRunning(target.app)) {
      process.kill(-target.app.pid, "SIGKILL");
    }
    const targetDatabase = new URL(database);
    targetDatabase.pathname = `/${target.databaseName}`;
    const { SANBI_E2E_INSTANCE } = appEnv(env, targetDatabase);
    if (
      target.url &&
      (await matchesApp(new URL(target.url), SANBI_E2E_INSTANCE))
    ) {
      throw new Error(
        `The app at ${target.url} is still running, but its process could not be identified. Stop it, then run this again.`,
      );
    }
    const maintenance = new URL(database);
    maintenance.pathname = "/postgres";
    const sql = postgres(maintenance.href, {
      max: 1,
      connect_timeout: DATABASE_CONNECT_TIMEOUT_SECONDS,
      onnotice: () => undefined,
    });
    try {
      await sql`DROP DATABASE IF EXISTS ${sql(target.databaseName)} WITH (FORCE)`;
    } finally {
      await sql.end();
    }
    await rm(path.join(target.directory, "private"), {
      recursive: true,
      force: true,
    });
    await recordVerifyRun(target, {
      finishedAt: new Date().toISOString(),
      databaseRemoved: true,
      recoveredByStop: true,
    });
  }
  console.log(
    `Stopped run ${target.id} and dropped its database. Evidence is in ${path.relative(process.cwd(), path.join(target.directory, "evidence"))}.`,
  );
  return 0;
};

const doctor = async (dependencies: VerifyDependencies) => {
  let healthy = true;
  const report = (passed: boolean, message: string) => {
    healthy &&= passed;
    console.log(`${passed ? "ok  " : "FAIL"} ${message}`);
  };
  const attempt = async <T>(
    description: string,
    action: () => Promise<T>,
  ): Promise<T | undefined> => {
    try {
      const result = await action();
      report(true, description);
      return result;
    } catch (error) {
      const [reason] = (
        error instanceof Error ? error.message : "failed"
      ).split("\n");
      report(false, `${description}: ${reason}`);
      return undefined;
    }
  };

  // Loading .env.e2e already checked that the URL is loopback and keys are test keys.
  report(true, ".env.e2e has a local database and Clerk test keys");
  await attempt("Local Postgres accepts connections", async () => {
    const maintenance = new URL(dependencies.database);
    maintenance.pathname = "/postgres";
    const sql = postgres(maintenance.href, {
      max: 1,
      connect_timeout: DATABASE_CONNECT_TIMEOUT_SECONDS,
    });
    try {
      await sql`SELECT 1`;
    } catch {
      throw new Error("start it with pnpm db:up");
    } finally {
      await sql.end();
    }
  });
  await attempt("Chromium is installed", async () => {
    const { chromium } = await import("@playwright/test");
    if (!existsSync(chromium.executablePath())) {
      throw new Error("run pnpm exec playwright install chromium");
    }
  });
  for (const run of await findUnfinishedRuns()) {
    if (!isSameProcessRunning(run.supervisor)) {
      report(
        false,
        `Run ${run.id} crashed. Clean it up with pnpm verify:sanbi stop ${run.id}`,
      );
    }
  }

  const live = await attempt(
    "This worktree's app is up and uses its own database",
    () => requireLiveRun(dependencies),
  );
  if (live) {
    const { run, url, env } = live;
    console.log(`     ${url.origin}, run ${run.id}`);
    report(
      run.commit === getCommit(),
      "The app was started from the current commit",
    );
    await attempt(
      "The saved sign-in opens the seeded organization",
      async () => {
        const { e2eIds } = await import("@testUtils/e2e/fixtures");
        const { browser, page } = await openSignedInPage(env, "desktop");
        try {
          await page.goto(`/${e2eIds.organizationId}`);
          await page
            .getByRole("heading", { name: "Upcoming sets" })
            .waitFor({ timeout: SIGN_IN_CHECK_TIMEOUT_MS });
        } catch {
          throw new Error("run pnpm verify:sanbi sign-in");
        } finally {
          await browser.close();
        }
      },
    );
  }
  return healthy ? 0 : 1;
};

const look = async (args: string[], dependencies: VerifyDependencies) => {
  const { selected, positional } = parseViewports(args);
  const [target] = positional;
  if (!target?.startsWith("/") || target.startsWith("//")) {
    throw new Error("Give a path in the app, such as /<organization id>.");
  }
  const { run, env } = await requireLiveRun(dependencies);
  const { capturePage } = await import("./browser");
  const directory = await createEvidenceDirectory(run, "look");
  await Promise.all(
    selected.map(async (viewport) => {
      const { browser, page, runtimeErrors } = await openSignedInPage(
        env,
        viewport,
      );
      try {
        await page.goto(target);
        // Pages stream in and then fetch, so give the data a chance to arrive.
        await page
          .waitForLoadState("networkidle", { timeout: 10_000 })
          .catch(() => undefined);
        const files = await capturePage(page, path.join(directory, viewport));
        console.log(
          [
            `${viewport} (${viewports[viewport].width}px): ${new URL(page.url()).pathname}`,
            ...files.map((file) => `  ${path.relative(process.cwd(), file)}`),
            ...[...runtimeErrors].map((error) => `  ${error}`),
          ].join("\n"),
        );
      } finally {
        await browser.close();
      }
    }),
  );
  return 0;
};

const readFeature = async (slug: string): Promise<MappedFeature> => {
  const available = (await readdir(FEATURES_DIRECTORY))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .map((file) => path.basename(file, ".md"));
  if (!available.includes(slug)) {
    throw new Error(`Choose one mapped feature: ${available.join(", ")}.`);
  }
  return parseFeatureMap(
    slug,
    await readFile(path.join(FEATURES_DIRECTORY, `${slug}.md`), "utf8"),
  );
};

const readJourneyResults = async (directory: string) => {
  const files = existsSync(directory) ? await readdir(directory) : [];
  return Promise.all(
    files
      .sort()
      .map(async (file) =>
        journeyResultSchema.parse(
          JSON.parse(await readFile(path.join(directory, file), "utf8")),
        ),
      ),
  );
};

/** Each journey reseeds the database, so two checks would break each other. */
const withCheckLock = async <T>(run: VerifyRun, action: () => Promise<T>) => {
  const lockFile = path.join(run.directory, "private", "check.lock");
  const write = () =>
    writeFile(lockFile, JSON.stringify(getProcessIdentity(process.pid)), {
      flag: "wx",
    });
  try {
    await write();
  } catch {
    const holder = JSON.parse(await readFile(lockFile, "utf8")) as Parameters<
      typeof isSameProcessRunning
    >[0];
    if (isSameProcessRunning(holder)) {
      throw new Error(
        "Another check is using this app. Wait for it to finish.",
      );
    }
    await rm(lockFile);
    await write();
  }
  try {
    return await action();
  } finally {
    await rm(lockFile, { force: true });
  }
};

const check = async (args: string[], dependencies: VerifyDependencies) => {
  const { selected, positional } = parseViewports(args);
  const feature = await readFeature(positional[0] ?? "");
  const { run, url, env } = await requireLiveRun(dependencies);
  return withCheckLock(run, async () => {
    const directory = await createEvidenceDirectory(run, feature.slug);
    const results = path.join(directory, "results");
    const exitCode = await dependencies.run(
      [
        "playwright",
        "test",
        `--config=${SKILL_DIRECTORY}/playwright.config.ts`,
        ...selected.map((viewport) => `--project=${viewport}`),
        `/${feature.slug}.journey.ts`,
      ],
      { ...env, SANBI_VERIFY_EVIDENCE_DIR: directory },
    );
    const dirty = !!execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
    }).trim();
    const report = buildReport({
      feature,
      driven: selected,
      journeys: await readJourneyResults(results),
      runnerPassed: exitCode === 0,
      context: {
        Checked: new Date().toISOString(),
        Commit: `${getCommit()}${dirty ? " with uncommitted changes" : ""}`,
        App: `${url.origin}, run ${run.id}`,
        Viewports: selected
          .map(
            (viewport) =>
              `${viewport} ${viewports[viewport].width}x${viewports[viewport].height}`,
          )
          .join(", "),
      },
    });
    const { markdown, ...summary } = report;
    await writeFile(path.join(directory, "report.md"), markdown);
    await writeFile(
      path.join(directory, "report.json"),
      JSON.stringify(summary, null, 2) + "\n",
    );
    console.log(
      `\n${markdown}\nReport: ${path.relative(process.cwd(), path.join(directory, "report.md"))}`,
    );
    return report.result === "VERIFIED" ? 0 : 1;
  });
};

export const runVerifyCommand = async (
  [command, ...args]: string[],
  dependencies: VerifyDependencies,
): Promise<number> => {
  switch (command) {
    case "start":
      return start(dependencies);
    case "doctor":
      return doctor(dependencies);
    case "look":
      return look(args, dependencies);
    case "check":
      return check(args, dependencies);
    case "sign-in": {
      const { env } = await requireLiveRun(dependencies);
      // Without --no-deps this would also reseed the database.
      return dependencies.run([...signInArgs, "--no-deps"], env);
    }
    case "stop":
      return stop(args, dependencies);
    default:
      throw new Error(USAGE);
  }
};
