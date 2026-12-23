import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv, stripVTControlCharacters } from "node:util";
import postgres from "postgres";

import { runVerifyCommand } from "./verify/commands";
import {
  closeBrowserAccess,
  getProcessIdentity,
  type ProcessIdentity,
  RUNS_DIRECTORY,
  writeRunFile,
} from "./verify/runs";

const FAILURE_EXIT_CODE = 1;
const SIGHUP_EXIT_CODE = 129;
const SIGINT_EXIT_CODE = 130;
const SIGTERM_EXIT_CODE = 143;
const GRACEFUL_SHUTDOWN_SIGNAL = "SIGTERM";
const FORCE_SHUTDOWN_SIGNAL = "SIGKILL";
const CHILD_SHUTDOWN_GRACE_MS = 5_000;

const AUTOMATIC_PORT = 0;
const DEFAULT_MANUAL_APP_PORT = 3100;
const MAX_TCP_PORT = 65_535;
const APP_STARTUP_TIMEOUT_SECONDS = 120;
const STARTUP_HEALTH_CHECK_TIMEOUT_MS = 2_000;
const STARTUP_HEALTH_CHECK_INTERVAL_MS = 250;
const REUSE_HEALTH_CHECK_TIMEOUT_MS = 10_000;

const DEFAULT_POSTGRES_PORT = "5432";
const POSTGRES_CONNECT_TIMEOUT_SECONDS = 5;
const POSTGRES_CLOSE_TIMEOUT_SECONDS = 5;
const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIRECTORY_MODE = 0o700;

const [mode, ...args] = process.argv.slice(2);
const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];
const children = new Map<ChildProcess, Promise<number>>();
const interruption = new AbortController();
const interrupted = new Promise<number>((resolve) => {
  interruption.signal.addEventListener(
    "abort",
    () => resolve(FAILURE_EXIT_CODE),
    { once: true },
  );
});
let signalExitCode: number | undefined;

const stop = (child: ChildProcess, signal: NodeJS.Signals) => {
  if (!child.pid) {
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
};

for (const [signal, code] of [
  ["SIGHUP", SIGHUP_EXIT_CODE],
  ["SIGINT", SIGINT_EXIT_CODE],
  [GRACEFUL_SHUTDOWN_SIGNAL, SIGTERM_EXIT_CODE],
] as const) {
  process.on(signal, () => {
    signalExitCode ??= code;
    interruption.abort();
  });
}

const start = (args: string[], env: NodeJS.ProcessEnv, capture = false) => {
  interruption.signal.throwIfAborted();
  const child = spawn("pnpm", ["exec", ...args], {
    env,
    detached: true,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  const exit = new Promise<number>((resolve) => {
    child.once("error", () => resolve(FAILURE_EXIT_CODE));
    child.once("close", (code) => resolve(code ?? FAILURE_EXIT_CODE));
  });
  children.set(child, exit);
  return { child, exit };
};

const run = async (
  args: string[],
  env: NodeJS.ProcessEnv,
  onSpawn?: (pid: number) => void,
) => {
  const { child, exit } = start(args, env);
  if (child.pid) {
    onSpawn?.(child.pid);
  }
  const code = await Promise.race([exit, interrupted]);
  // A signal may have stopped the parent before all its descendants exited.
  if (!interruption.signal.aborted) {
    children.delete(child);
  }
  interruption.signal.throwIfAborted();
  return code;
};

const stopChildren = async () => {
  for (const child of children.keys()) {
    stop(child, GRACEFUL_SHUTDOWN_SIGNAL);
  }
  let deadline: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      Promise.all(children.values()),
      new Promise((resolve) => {
        deadline = setTimeout(resolve, CHILD_SHUTDOWN_GRACE_MS);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
    for (const child of children.keys()) {
      stop(child, FORCE_SHUTDOWN_SIGNAL);
    }
    children.clear();
  }
};

const loadEnv = async () => {
  const source = await readFile(".env.e2e", "utf8").catch(() => {
    throw new Error("Create .env.e2e from .env.e2e.example first.");
  });
  const file = parseEnv(source);
  if (
    file.SANBI_E2E !== "1" ||
    !file.DATABASE_URL ||
    file.DATABASE_URL !== file.POSTGRES_URL
  ) {
    throw new Error(
      "Set SANBI_E2E=1 and matching DATABASE_URL and POSTGRES_URL in .env.e2e.",
    );
  }

  const database = URL.parse(file.DATABASE_URL);
  if (
    !database ||
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    !loopbackHosts.includes(database.hostname) ||
    database.search ||
    !/^\/sanbi_e2e(?:_[a-z0-9_]+)?$/.test(database.pathname)
  ) {
    throw new Error(
      "Use a loopback Postgres URL with no query parameters and a sanbi_e2e database name.",
    );
  }
  // An explicit port keeps Postgres from falling back to PGPORT.
  database.port ||= DEFAULT_POSTGRES_PORT;

  const env = { ...process.env, ...file };
  for (const name of [
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    "CLERK_PUBLISHABLE_KEY",
    "CLERK_SECRET_KEY",
    "E2E_CLERK_USER_EMAIL",
    "E2E_CLERK_USER_ID",
    "PLAYWRIGHT_SKIP_WEB_SERVER",
    "SANBI_E2E_OUTPUT_DIR",
    "SANBI_E2E_AUTH_FILE",
  ]) {
    env[name] = file[name];
  }
  env.CLERK_PUBLISHABLE_KEY ??= env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  return { database, env };
};

const appEnv = (env: NodeJS.ProcessEnv, database: URL) => {
  const instance = createHash("sha256")
    .update(`${database.hostname}:${database.port}${database.pathname}`)
    .digest("hex");
  return {
    ...env,
    DATABASE_URL: database.href,
    POSTGRES_URL: database.href,
    SANBI_E2E_INSTANCE: instance,
    // Keeps the browser bundle from reporting local runs to the real Sentry project.
    NEXT_PUBLIC_SANBI_E2E: "1",
  };
};

const getPort = (value: string | undefined, fallback: number) => {
  if (value === undefined) {
    return fallback;
  }
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > MAX_TCP_PORT) {
    throw new Error(`E2E_PORT must be an integer from 1 to ${MAX_TCP_PORT}.`);
  }
  return port;
};

const nextArgs = (port: number) => {
  return ["next", "dev", "--hostname", "localhost", "--port", String(port)];
};

const checkPort = async (port: number) => {
  // A fixed localhost port must be free on both address families.
  for (const host of ["127.0.0.1", "::1"]) {
    await new Promise<void>((resolve, reject) => {
      const probe = createServer();
      probe.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EAFNOSUPPORT" || error.code === "EADDRNOTAVAIL") {
          resolve();
        } else if (error.code === "EADDRINUSE") {
          reject(
            new Error(`E2E port ${port} is occupied. Choose another E2E_PORT.`),
          );
        } else {
          reject(new Error(`Could not check E2E port ${port}.`));
        }
      });
      probe.listen({ host, port }, () => probe.close(() => resolve()));
    });
  }
};

const matchesApp = async (
  baseURL: URL,
  instance: string,
  timeoutMs: number,
) => {
  try {
    const response = await fetch(new URL("/api/e2e/health", baseURL), {
      redirect: "error",
      signal: AbortSignal.any([
        interruption.signal,
        AbortSignal.timeout(timeoutMs),
      ]),
    });
    return (
      response.ok && response.headers.get("x-sanbi-e2e-instance") === instance
    );
  } catch {
    return false;
  }
};

const startApp = async (
  port: number,
  env: ReturnType<typeof appEnv>,
  output: string,
  onSpawn: (app: ProcessIdentity | undefined) => Promise<void>,
) => {
  const { child, exit } = start(nextArgs(port), env, true);
  await onSpawn(child.pid ? getProcessIdentity(child.pid) : undefined);
  const log = createWriteStream(path.join(output, "next.log"), {
    mode: PRIVATE_FILE_MODE,
  });
  child.stdout?.pipe(log, { end: false });
  child.stderr?.pipe(log, { end: false });
  void exit.then(() => log.end());

  let url: URL | undefined;
  let occupied = false;
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) {
      continue;
    }
    createInterface({ input: stream }).on("line", (rawLine) => {
      const line = stripVTControlCharacters(rawLine);
      const local = /Local:\s+(http:\/\/localhost:\d+)/.exec(line)?.[1];
      if (local) {
        url = new URL(local);
      }
      if (line.includes("EADDRINUSE")) {
        occupied = true;
      }
    });
  }

  const waiting = new AbortController();
  const signal = AbortSignal.any([interruption.signal, waiting.signal]);
  const startup = async () => {
    const deadline = Date.now() + APP_STARTUP_TIMEOUT_SECONDS * 1_000;
    while (Date.now() < deadline) {
      if (
        url &&
        (await matchesApp(
          url,
          env.SANBI_E2E_INSTANCE,
          STARTUP_HEALTH_CHECK_TIMEOUT_MS,
        ))
      ) {
        return url;
      }
      await delay(STARTUP_HEALTH_CHECK_INTERVAL_MS, undefined, { signal });
    }
    throw new Error(
      `The E2E app did not become ready within ${APP_STARTUP_TIMEOUT_SECONDS} seconds. See next.log.`,
    );
  };

  const urlReady = await Promise.race([
    startup(),
    exit.then(() => {
      throw new Error(
        occupied
          ? `E2E port ${port} is occupied. Unset E2E_PORT to pick a free port.`
          : "The E2E app exited before becoming ready. See next.log.",
      );
    }),
  ]).finally(() => waiting.abort());
  return { url: urlReady, appExited: exit };
};

type ManagedRunOptions = {
  /** Fixed port to use, or undefined to pick a free one. */
  requestedPort: string | undefined;
  /** Extra fields for run.json. */
  details?: object;
  /** Keep browser output in a private directory that is deleted with the run. */
  deletePrivateOutput?: boolean;
  /** What to do while the app is up. Resolves to the exit code. */
  work: (
    env: NodeJS.ProcessEnv,
    url: URL,
    record: (status: object) => Promise<void>,
    runDirectory: string,
  ) => Promise<number>;
};

const managedRun = async (
  database: URL,
  baseEnv: NodeJS.ProcessEnv,
  {
    requestedPort,
    details = {},
    deletePrivateOutput = false,
    work,
  }: ManagedRunOptions,
) => {
  const port = getPort(requestedPort, AUTOMATIC_PORT);
  if (port !== AUTOMATIC_PORT) {
    await checkPort(port);
  }
  const id = randomUUID().replaceAll("-", "");
  const databaseName = `sanbi_e2e_${id}`;
  const output = path.resolve(RUNS_DIRECTORY, id);
  const browserOutput = deletePrivateOutput
    ? path.join(output, "private")
    : output;
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const dirty = !!execFileSync("git", ["status", "--porcelain"], {
    encoding: "utf8",
  }).trim();
  const startedAt = new Date().toISOString();
  await mkdir(browserOutput, {
    recursive: true,
    mode: PRIVATE_DIRECTORY_MODE,
  });
  let record: object = {
    commit,
    dirty,
    startedAt,
    databaseName,
    ...details,
  };
  const recordRun = (status: object) => {
    record = { ...record, ...status };
    return writeRunFile(output, record);
  };
  await recordRun({});
  console.log(
    `E2E evidence will be saved in ${path.relative(process.cwd(), output)}`,
  );

  const target = new URL(database);
  target.pathname = `/${databaseName}`;
  const env = {
    ...appEnv(baseEnv, target),
    SANBI_E2E_OUTPUT_DIR: browserOutput,
    SANBI_E2E_AUTH_FILE: path.join(browserOutput, "auth", "chromium-user.json"),
  };
  const maintenance = new URL(database);
  maintenance.pathname = "/postgres";
  const sql = postgres(maintenance.href, {
    max: 1,
    connect_timeout: POSTGRES_CONNECT_TIMEOUT_SECONDS,
  });
  let created = false;
  let appPort: number | undefined;
  let exitCode = FAILURE_EXIT_CODE;
  let databaseRemoved = false;

  try {
    try {
      await sql`CREATE DATABASE ${sql(databaseName)}`;
      created = true;
    } catch {
      throw new Error(
        "Could not create an E2E database. Check local Postgres and the role's CREATEDB permission.",
      );
    }

    if (await run(["drizzle-kit", "push"], env)) {
      throw new Error(
        "Could not push the schema to the disposable E2E database.",
      );
    }

    const { url, appExited } = await startApp(port, env, output, (app) =>
      recordRun({ app }),
    );
    appPort = Number(url.port);
    console.log(`E2E app listening on ${url.origin}`);
    exitCode = await Promise.race([
      work(
        {
          ...env,
          E2E_PORT: url.port,
          PLAYWRIGHT_BASE_URL: url.origin,
          PLAYWRIGHT_SKIP_WEB_SERVER: "1",
        },
        url,
        recordRun,
        output,
      ),
      appExited.then(() => {
        throw new Error(
          "The E2E app exited before Playwright finished. See next.log.",
        );
      }),
    ]);
  } finally {
    await stopChildren();
    if (deletePrivateOutput) {
      try {
        await closeBrowserAccess(output);
        await rm(browserOutput, { recursive: true, force: true });
      } catch (error) {
        exitCode = FAILURE_EXIT_CODE;
        await recordRun({ privateOutputRemains: true });
        console.error(error instanceof Error ? error.message : error);
      }
    }
    try {
      if (created) {
        await sql`DROP DATABASE ${sql(databaseName)} WITH (FORCE)`;
        databaseRemoved = true;
      }
    } catch {
      exitCode = FAILURE_EXIT_CODE;
      console.error(
        `Could not remove disposable E2E database ${databaseName}.`,
      );
    } finally {
      await sql.end({ timeout: POSTGRES_CLOSE_TIMEOUT_SECONDS });
      await recordRun({
        finishedAt: new Date().toISOString(),
        exitCode: signalExitCode ?? exitCode,
        appPort,
        created,
        databaseRemoved,
      });
    }
  }
  return exitCode;
};

const main = async () => {
  const { database, env: fileEnv } = await loadEnv();
  const env = appEnv(fileEnv, database);
  if (mode === "push") {
    return run(["drizzle-kit", "push", ...args], env);
  }
  if (mode === "seed") {
    return run(["tsx", "./src/server/db/seed-e2e.ts", ...args], env);
  }
  if (
    !fileEnv.CLERK_SECRET_KEY?.startsWith("sk_test_") ||
    !fileEnv.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_") ||
    fileEnv.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY !== fileEnv.CLERK_PUBLISHABLE_KEY
  ) {
    throw new Error(
      "Set matching Clerk test publishable keys and a Clerk test secret in .env.e2e.",
    );
  }
  if (mode === "run") {
    return managedRun(database, fileEnv, {
      requestedPort: fileEnv.E2E_PORT,
      work: (runEnv) => run(["playwright", "test", ...args], runEnv),
    });
  }
  if (mode === "verify") {
    return runVerifyCommand(args, {
      database,
      env: fileEnv,
      appEnv,
      matchesApp: (url, instance) =>
        matchesApp(url, instance, REUSE_HEALTH_CHECK_TIMEOUT_MS),
      run,
      signal: interruption.signal,
      startManagedRun: ({ details, whenReady }) =>
        managedRun(database, fileEnv, {
          // A port copied between worktrees in .env.e2e would collide.
          requestedPort: undefined,
          details,
          deletePrivateOutput: true,
          work: async (runEnv, url, record, runDirectory) => {
            await whenReady(runEnv, url, record, runDirectory);
            await interrupted;
            // Stopping a ready app is how this command normally ends.
            signalExitCode = undefined;
            return 0;
          },
        }),
    });
  }
  if (mode === "serve") {
    const port = getPort(fileEnv.E2E_PORT, DEFAULT_MANUAL_APP_PORT);
    await checkPort(port);
    return run(nextArgs(port), env);
  }

  if (mode === "reuse") {
    const url = URL.parse(process.env.PLAYWRIGHT_BASE_URL ?? "");
    if (
      !url ||
      !["http:", "https:"].includes(url.protocol) ||
      !loopbackHosts.includes(url.hostname) ||
      url.href !== `${url.origin}/`
    ) {
      throw new Error(
        "Set PLAYWRIGHT_BASE_URL to the origin of your local E2E app.",
      );
    }
    if (
      !(await matchesApp(
        url,
        env.SANBI_E2E_INSTANCE,
        REUSE_HEALTH_CHECK_TIMEOUT_MS,
      ))
    ) {
      throw new Error(
        "Start the target with pnpm dev:e2e and the same .env.e2e database before reusing it.",
      );
    }
    return run(["playwright", "test", ...args], {
      ...env,
      PLAYWRIGHT_BASE_URL: url.origin,
      PLAYWRIGHT_SKIP_WEB_SERVER: "1",
    });
  }
  throw new Error("Unknown E2E command.");
};

try {
  process.exitCode = await main();
} catch (error) {
  if (!signalExitCode) {
    console.error(
      error instanceof Error ? error.message : "E2E command failed.",
    );
  }
  process.exitCode = FAILURE_EXIT_CODE;
} finally {
  await stopChildren();
  if (signalExitCode) {
    process.exitCode = signalExitCode;
  }
}
