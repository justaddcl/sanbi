import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

import { copyPublicEvidence } from "./artifacts";
import {
  checkEachFeature,
  formatSummary,
  listFeatureSlugs,
  selectShard,
} from "./checkAll";
import {
  buildReport,
  type JourneyResult,
  journeyResultSchema,
  type MappedFeature,
  parseFeatureMap,
  type ViewportName,
  viewportNames,
  viewports,
} from "./report";
import {
  closeBrowserAccess,
  findUnfinishedRuns,
  getProcessIdentity,
  holdBrowserLock,
  isSameProcessRunning,
  needsCleanup,
  readVerifyRun,
  recordBrowserProcess,
  recordVerifyRun,
  VERIFY_RUN_KIND,
  type VerifyRun,
} from "./runs";
import { type EvidenceReport, shareEvidence } from "./share";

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
  check --all [viewport]        Prove every mapped feature, one after another
  share <pr> <feature...>       Update the evidence comment on a pull request
  sign-in                       Replace an expired sign-in
  stop [run id]                 Stop the app and drop its database

Viewport is --desktop or --mobile. Both are used by default.`;

type RunCommand = (
  args: string[],
  env: NodeJS.ProcessEnv,
  onSpawn?: (pid: number) => void,
) => Promise<number>;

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
  /** Aborted when this command is told to stop. */
  signal: AbortSignal;
  startManagedRun: (options: {
    details: object;
    whenReady: (
      env: NodeJS.ProcessEnv,
      url: URL,
      record: (status: object) => Promise<void>,
      runDirectory: string,
    ) => Promise<void>;
  }) => Promise<number>;
};

const signInArgs = ["playwright", "test", "--project=setup-auth-chromium"];

const getCommit = () =>
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

const hasUncommittedChanges = () =>
  !!execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();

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
  // Redaction reads these to know which values to remove.
  Object.assign(process.env, {
    CLERK_SECRET_KEY: env.CLERK_SECRET_KEY,
    E2E_CLERK_USER_EMAIL: env.E2E_CLERK_USER_EMAIL,
    E2E_CLERK_USER_ID: env.E2E_CLERK_USER_ID,
    SANBI_E2E_AUTH_FILE: env.SANBI_E2E_AUTH_FILE,
  });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      ...getViewportOptions(viewport),
      baseURL: env.PLAYWRIGHT_BASE_URL,
      storageState: env.SANBI_E2E_AUTH_FILE,
    });
    const runtimeErrors = collectRuntimeErrors(context);
    return { browser, page: await context.newPage(), runtimeErrors };
  } catch (error) {
    await browser.close();
    throw error;
  }
};

const start = async ({
  database,
  run,
  startManagedRun,
}: VerifyDependencies) => {
  const [unfinished] = await findUnfinishedRuns();
  if (unfinished) {
    throw new Error(
      `This worktree already has a verification run: ${describeRun(unfinished)}. Use it, or stop it with pnpm verify:sanbi stop.`,
    );
  }
  return startManagedRun({
    details: {
      kind: VERIFY_RUN_KIND,
      databaseServer: database.host,
      supervisor: getProcessIdentity(process.pid),
    },
    whenReady: async (env, url, record, runDirectory) => {
      console.log("Seeding the database and signing in...");
      const exitCode = await run(signInArgs, env, (pid) =>
        recordBrowserProcess(runDirectory, pid),
      );
      if (exitCode) {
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
  if (!target || !needsCleanup(target)) {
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
    if (!current || needsCleanup(current)) {
      throw new Error(
        `Run ${target.id} did not clean up fully. Check that Postgres is running, then run stop again. Its database is ${target.databaseName}.`,
      );
    }
  } else {
    // The supervisor is gone but left something behind, so finish its work.
    if (target.databaseServer !== database.host) {
      throw new Error(
        `Run ${target.id} used Postgres at ${target.databaseServer ?? "an unknown address"}, but .env.e2e now points to ${database.host}. Point it back, then run stop again.`,
      );
    }
    await closeBrowserAccess(target.directory);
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
      privateOutputRemains: false,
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
  // Resolved as a browser would, because "//host" and "/\host" leave the app.
  const appOrigin = "http://localhost";
  if (
    !target?.startsWith("/") ||
    URL.parse(target, appOrigin)?.origin !== appOrigin
  ) {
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

const readFeatureSlugs = async () =>
  listFeatureSlugs(await readdir(FEATURES_DIRECTORY));

const readFeature = async (slug: string): Promise<MappedFeature> => {
  const available = await readFeatureSlugs();
  if (!available.includes(slug)) {
    throw new Error(`Choose one mapped feature: ${available.join(", ")}.`);
  }
  return parseFeatureMap(
    slug,
    await readFile(path.join(FEATURES_DIRECTORY, `${slug}.md`), "utf8"),
  );
};

/** Splits by the number of checks, which is roughly what a feature costs. */
const readShardFeatures = async (env: NodeJS.ProcessEnv) => {
  const weights = await Promise.all(
    (await readFeatureSlugs()).map(async (slug) => {
      // A broken map still has to be given to a container, which fails on it.
      const weight = await readFeature(slug).then(
        ({ checks }) => checks.length,
        () => 1,
      );
      return [slug, weight] as const;
    }),
  );
  return selectShard(Object.fromEntries(weights), env);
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

/** Moves recordings out of the private output, which is deleted on stop. */
const saveRecordings = async (
  run: VerifyRun,
  directory: string,
  journeys: JourneyResult[],
) => {
  await mkdir(path.join(directory, "recordings"));
  const recordings: EvidenceReport["recordings"] = [];
  for (const { journey, viewport, output } of journeys) {
    const source = path.join(
      run.directory,
      "private",
      "journeys",
      output,
      "video.webm",
    );
    if (existsSync(source)) {
      const file = `recordings/${viewport}-${recordings.length + 1}.webm`;
      await copyFile(source, path.join(directory, file));
      recordings.push({ journey, viewport, file });
    }
  }
  return recordings;
};

/** Runs one feature's journey against the live app and writes its report. */
const checkFeature = async (
  feature: MappedFeature,
  selected: ViewportName[],
  { run, url, env }: Awaited<ReturnType<typeof requireLiveRun>>,
  dependencies: VerifyDependencies,
) => {
  const directory = await createEvidenceDirectory(run, feature.slug);
  const results = path.join(directory, "results");
  const commit = getCommit();
  const startedDirty = hasUncommittedChanges();
  const exitCode = await dependencies.run(
    [
      "playwright",
      "test",
      `--config=${SKILL_DIRECTORY}/playwright.config.ts`,
      ...selected.map((viewport) => `--project=${viewport}`),
      `/${feature.slug}.journey.ts`,
    ],
    { ...env, SANBI_VERIFY_EVIDENCE_DIR: directory },
    (pid) => recordBrowserProcess(run.directory, pid),
  );
  // The app reloads as files change, so the code must match the commit from
  // start to finish for the evidence to prove it.
  const dirty =
    startedDirty || hasUncommittedChanges() || getCommit() !== commit;
  const checkedAt = new Date().toISOString();
  const journeys = await readJourneyResults(results);
  const recordings = await saveRecordings(run, directory, journeys);
  const report = buildReport({
    feature,
    driven: selected,
    journeys,
    runnerPassed: exitCode === 0,
    context: {
      Checked: checkedAt,
      Commit: `${commit}${dirty ? " with uncommitted or changing code" : ""}`,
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
    JSON.stringify(
      {
        title: feature.title,
        commit,
        dirty,
        checkedAt,
        ...summary,
        recordings,
        showedPrivateText: journeys.some(
          (journey) => journey.showedPrivateText,
        ),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `\n${markdown}\nReport: ${path.relative(process.cwd(), path.join(directory, "report.md"))}`,
  );
  const artifacts = dependencies.env.SANBI_VERIFY_ARTIFACTS_DIR;
  if (artifacts) {
    await copyPublicEvidence(directory, path.join(artifacts, feature.slug));
  }
  return report.result;
};

const check = async (args: string[], dependencies: VerifyDependencies) => {
  const all = args.includes("--all");
  const { selected, positional } = parseViewports(
    args.filter((arg) => arg !== "--all"),
  );
  if (all && positional.length > 0) {
    throw new Error("Give a feature or --all, not both.");
  }
  const feature = all ? undefined : await readFeature(positional[0] ?? "");
  const live = await requireLiveRun(dependencies);
  await holdBrowserLock(live.run.directory);
  if (feature) {
    const result = await checkFeature(feature, selected, live, dependencies);
    return result === "VERIFIED" ? 0 : 1;
  }

  const features = await readShardFeatures(dependencies.env);
  console.log(`Features to check: ${features.join(", ")}`);
  const outcomes = await checkEachFeature(
    features,
    async (slug) => {
      console.log(`\nChecking ${slug}...`);
      const journey = `journeys/${slug}.journey.ts`;
      if (!existsSync(path.join(SKILL_DIRECTORY, journey))) {
        throw new Error(`It is mapped but has no ${journey}.`);
      }
      return checkFeature(
        await readFeature(slug),
        selected,
        live,
        dependencies,
      );
    },
    dependencies.signal,
  );
  console.log(formatSummary(outcomes));
  return outcomes.every(({ result }) => result === "VERIFIED") ? 0 : 1;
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
    case "share": {
      const [pullRequest = "", ...features] = args;
      if (
        !/^\d+$/.test(pullRequest) ||
        features.length === 0 ||
        !features.every((feature) => /^[a-z0-9-]+$/.test(feature))
      ) {
        throw new Error(
          "Give a pull request number and one or more mapped features.",
        );
      }
      return (await shareEvidence(pullRequest, [...new Set(features)])) ? 0 : 1;
    }
    case "sign-in": {
      const { run, env } = await requireLiveRun(dependencies);
      await holdBrowserLock(run.directory);
      // Without --no-deps this would also reseed the database.
      return dependencies.run([...signInArgs, "--no-deps"], env, (pid) =>
        recordBrowserProcess(run.directory, pid),
      );
    }
    case "stop":
      return stop(args, dependencies);
    default:
      throw new Error(USAGE);
  }
};
