/** @jest-environment node */

import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, get, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const repository = process.cwd();
const gitDirectory = execFileSync("git", ["rev-parse", "--absolute-git-dir"], {
  encoding: "utf8",
}).trim();
const COMMAND_TIMEOUT_MS = 10_000;
const HTTP_REQUEST_TIMEOUT_MS = 2_000;
const SIGTERM_EXIT_CODE = 143;

let directory: string;
let server: Server | undefined;

const run = (
  mode: "run" | "reuse" | "verify",
  env: Partial<NodeJS.ProcessEnv> = {},
  args: string[] = [],
) => {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "--import",
      path.join(directory, "mock-postgres.mjs"),
      path.join(repository, "src/scripts/e2e.ts"),
      mode,
      ...args,
    ],
    {
      cwd: repository,
      env: {
        ...process.env,
        PATH: `${path.join(directory, "bin")}${path.delimiter}${process.env.PATH}`,
        GIT_DIR: gitDirectory,
        GIT_WORK_TREE: repository,
        SANBI_TEST_DIRECTORY: directory,
        NODE_OPTIONS: "",
        // The preload redirects this invocation to the temporary env file.
        E2E_PORT: undefined,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  let resolvePlaywrightStarted: (appURL: URL) => void;
  const playwrightStarted = new Promise<URL>((resolve) => {
    resolvePlaywrightStarted = resolve;
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      if (output.includes("Playwright started")) {
        const appURL = /E2E app listening on (http:\/\/localhost:\d+)/.exec(
          output,
        )?.[1];
        if (appURL) {
          resolvePlaywrightStarted(new URL("/api/e2e/health", appURL));
        }
      }
    });
  }
  const finished = new Promise<{ code: number | null; output: string }>(
    (resolve, reject) => {
      const deadline = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`E2E runner timed out:\n${output}`));
      }, COMMAND_TIMEOUT_MS);
      child.once("error", (error) => {
        clearTimeout(deadline);
        reject(error);
      });
      child.once("close", (code) => {
        clearTimeout(deadline);
        resolve({ code, output });
      });
    },
  );
  return { child, finished, playwrightStarted };
};

const requestApp = (url: URL) =>
  new Promise<number | undefined>((resolve, reject) => {
    get(
      url,
      { agent: false, signal: AbortSignal.timeout(HTTP_REQUEST_TIMEOUT_MS) },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    ).once("error", reject);
  });

const listen = async () => {
  server = createServer((_request, response) => {
    response.writeHead(200, { "x-sanbi-e2e-instance": "different-database" });
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected a TCP address for the test server.");
  }
  return address.port;
};

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "sanbi-e2e-test-"));
  await mkdir(path.join(directory, "bin"));
  await writeFile(
    path.join(directory, ".env.e2e"),
    [
      "SANBI_E2E=1",
      "DATABASE_URL=postgresql://localhost:5432/sanbi_e2e",
      "POSTGRES_URL=postgresql://localhost:5432/sanbi_e2e",
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_fixture",
      "CLERK_SECRET_KEY=sk_test_fixture",
    ].join("\n"),
  );
  await writeFile(
    path.join(directory, "mock-postgres.mjs"),
    `
      import { registerHooks } from "node:module";
      import { appendFileSync } from "node:fs";
      import { join } from "node:path";
      process.chdir(process.env.SANBI_TEST_DIRECTORY);
      globalThis.recordDbOperation = (operation) => {
        if (process.env.SANBI_TEST_FAIL_DROP && operation.startsWith("DROP")) {
          throw new Error("drop failed");
        }
        appendFileSync(join(process.cwd(), "database.log"), operation + "\\n");
      };
      const mock = 'data:text/javascript,' + encodeURIComponent(
        'export default () => Object.assign(' +
        '(strings, ...values) => Array.isArray(strings)' +
        ' ? Promise.resolve(globalThis.recordDbOperation(strings.join(values[0])))' +
        ' : strings, { end: async () => {} });'
      );
      registerHooks({
        resolve(specifier, context, nextResolve) {
          return specifier === "postgres"
            ? { url: mock, shortCircuit: true }
            : nextResolve(specifier, context);
        }
      });
    `,
  );
  await writeFile(
    path.join(directory, "bin", "pnpm"),
    `#!/usr/bin/env node
const http = require("node:http");
const fs = require("node:fs");
const command = process.argv[3];
fs.appendFileSync("commands.log", command + "\\n");
if (command === "next") {
  const server = http.createServer((request, response) => {
    if (request.url === "/stop") {
      response.end(() => process.exit(0));
      return;
    }
    response.writeHead(200, { "x-sanbi-e2e-instance": process.env.SANBI_E2E_INSTANCE });
    response.end();
  });
  server.listen(0, "localhost", () => {
    console.log("Local: http://localhost:" + server.address().port);
  });
} else if (command === "playwright" && process.env.SANBI_E2E_OUTPUT_DIR.endsWith("private")) {
  // Verification signs in and then leaves the app open.
  fs.mkdirSync(require("node:path").dirname(process.env.SANBI_E2E_AUTH_FILE), { recursive: true });
  fs.writeFileSync(process.env.SANBI_E2E_AUTH_FILE, "{}");
  if (process.env.SANBI_TEST_HANG_BROWSER) {
    console.log("Browser process " + process.pid);
    setInterval(() => {}, 1000);
  }
} else if (command === "playwright") {
  console.log("Playwright started");
  setInterval(() => {}, 1000);
}
`,
    { mode: 0o700 },
  );
});

afterEach(async () => {
  server?.close();
  server = undefined;
  await rm(directory, { recursive: true, force: true });
});

it("rejects an app connected to a different database before starting Playwright", async () => {
  const port = await listen();
  const { finished } = run("reuse", {
    PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${port}`,
  });

  const { code, output } = await finished;
  expect(code).toBe(1);
  expect(output).toContain("the same .env.e2e database");
  await expect(readdir(directory)).resolves.not.toContain("commands.log");
});

it("rejects an occupied port before creating a database or launching the app", async () => {
  const port = await listen();
  const { finished } = run("run", { E2E_PORT: String(port) });

  const { code, output } = await finished;
  expect(code).toBe(1);
  expect(output).toContain(`E2E port ${port} is occupied`);
  await expect(readdir(directory)).resolves.not.toContain("database.log");
  await expect(readdir(directory)).resolves.not.toContain("commands.log");
});

const waitForPlaywright = ({
  finished,
  playwrightStarted,
}: ReturnType<typeof run>) =>
  Promise.race([
    playwrightStarted,
    finished.then(({ output }) => {
      throw new Error(`Runner exited before Playwright started:\n${output}`);
    }),
  ]);

it("drops the database and stops the app when interrupted during Playwright", async () => {
  const execution = run("run");
  const { child, finished } = execution;
  const appURL = await waitForPlaywright(execution);
  try {
    await expect(requestApp(appURL)).resolves.toBe(200);
  } finally {
    child.kill("SIGTERM");
    await finished;
  }
  const result = await finished;
  if (result.code !== SIGTERM_EXIT_CODE) {
    throw new Error(
      `Expected exit code ${SIGTERM_EXIT_CODE}, got ${result.code}:\n${result.output}`,
    );
  }

  const databaseOperations = (
    await readFile(path.join(directory, "database.log"), "utf8")
  )
    .trim()
    .split("\n");
  const [create, drop] = databaseOperations;
  const databaseName = /^CREATE DATABASE (sanbi_e2e_[a-f0-9]+)$/.exec(
    create ?? "",
  )?.[1];
  expect(databaseName).toBeDefined();
  expect(drop).toBe(`DROP DATABASE ${databaseName} WITH (FORCE)`);
  await expect(requestApp(appURL)).rejects.toMatchObject({
    code: "ECONNREFUSED",
  });
}, 15_000);

it("fails the run if its app stops before Playwright finishes", async () => {
  const execution = run("run");
  const appURL = await waitForPlaywright(execution);
  await requestApp(new URL("/stop", appURL));

  const { code, output } = await execution.finished;
  expect(code).toBe(1);
  expect(output).toContain("The E2E app exited before Playwright finished");
  const databaseOperations = await readFile(
    path.join(directory, "database.log"),
    "utf8",
  );
  expect(databaseOperations).toContain("DROP DATABASE");
});

describe("verify", () => {
  const readRun = async () => {
    const [id = ""] = await readdir(path.join(directory, ".e2e-runs"));
    const runDirectory = path.join(directory, ".e2e-runs", id);
    const record = JSON.parse(
      await readFile(path.join(runDirectory, "run.json"), "utf8"),
    ) as { url: string; app: { pid: number }; databaseRemoved?: boolean };
    return { id, runDirectory, record };
  };

  const startVerification = async (env: Partial<NodeJS.ProcessEnv> = {}) => {
    const execution = run("verify", env, ["start"]);
    await new Promise<void>((resolve, reject) => {
      execution.child.stdout.on("data", (chunk: string) => {
        if (chunk.includes("Ready:")) {
          resolve();
        }
      });
      void execution.finished.then(
        ({ output }) => reject(new Error(`Exited before ready:\n${output}`)),
        reject,
      );
    });
    const { id, runDirectory, record } = await readRun();
    const evidence = path.join(runDirectory, "evidence", "report.md");
    await mkdir(path.dirname(evidence));
    await writeFile(evidence, "proof");
    return { ...execution, id, runDirectory, record, evidence };
  };

  const expectCleanedUp = async ({
    id,
    runDirectory,
    record,
    evidence,
  }: Awaited<ReturnType<typeof startVerification>>) => {
    await expect(
      requestApp(new URL("/api/e2e/health", record.url)),
    ).rejects.toMatchObject({ code: "ECONNREFUSED" });
    const operations = await readFile(
      path.join(directory, "database.log"),
      "utf8",
    );
    expect(operations.match(/DROP DATABASE.*/g)).toEqual([
      expect.stringContaining(`sanbi_e2e_${id} WITH (FORCE)`),
    ]);
    await expect(readdir(runDirectory)).resolves.not.toContain("private");
    await expect(readFile(evidence, "utf8")).resolves.toBe("proof");
    expect((await readRun()).record.databaseRemoved).toBe(true);
  };

  it("keeps the app open until stopped, then removes all but the evidence", async () => {
    const execution = await startVerification();
    await expect(
      requestApp(new URL("/api/e2e/health", execution.record.url)),
    ).resolves.toBe(200);

    const stopped = await run("verify", {}, ["stop"]).finished;

    expect(stopped).toMatchObject({ code: 0 });
    await expect(execution.finished).resolves.toMatchObject({ code: 0 });
    await expectCleanedUp(execution);
  }, 20_000);

  it("drops the database on a second stop when the first drop fails", async () => {
    const execution = await startVerification({ SANBI_TEST_FAIL_DROP: "1" });

    const failed = await run("verify", {}, ["stop"]).finished;
    expect(failed).toMatchObject({ code: 1 });
    await expect(execution.finished).resolves.toMatchObject({ code: 1 });

    const retried = await run("verify", {}, ["stop"]).finished;
    expect(retried).toMatchObject({ code: 0 });
    await expectCleanedUp(execution);
  }, 20_000);

  /** Force-kills a command while its browser runs, which orphans the browser. */
  const orphanBrowser = async (command: "start" | "sign-in") => {
    const { child, finished } = run(
      "verify",
      { SANBI_TEST_HANG_BROWSER: "1" },
      [command],
    );
    const browserPid = await new Promise<number>((resolve, reject) => {
      child.stdout.on("data", (chunk: string) => {
        const pid = /Browser process (\d+)/.exec(chunk)?.[1];
        if (pid) {
          resolve(Number(pid));
        }
      });
      finished.catch(reject);
    });
    child.kill("SIGKILL");
    await once(child, "exit");
    expect(() => process.kill(browserPid, 0)).not.toThrow();
    return browserPid;
  };

  it("stops the browser when start is killed while signing in", async () => {
    const browserPid = await orphanBrowser("start");

    const stopped = await run("verify", {}, ["stop"]).finished;

    expect(stopped).toMatchObject({ code: 0 });
    expect(() => process.kill(browserPid, 0)).toThrow("ESRCH");
    const { runDirectory, record } = await readRun();
    await expect(readdir(runDirectory)).resolves.not.toContain("private");
    expect(record.databaseRemoved).toBe(true);
  }, 20_000);

  it("keeps a crashed run when .env.e2e points to another Postgres", async () => {
    const execution = await startVerification();
    execution.child.kill("SIGKILL");
    await once(execution.child, "exit");
    const envFile = path.join(directory, ".env.e2e");
    const original = await readFile(envFile, "utf8");
    await writeFile(envFile, original.replaceAll(":5432", ":5433"));

    const refused = await run("verify", {}, ["stop"]).finished;
    expect(refused).toMatchObject({ code: 1 });
    expect((await readRun()).record.databaseRemoved).toBeUndefined();

    await writeFile(envFile, original);
    const stopped = await run("verify", {}, ["stop"]).finished;
    expect(stopped).toMatchObject({ code: 0 });
    await expectCleanedUp(execution);
  }, 20_000);

  it("stops the browser that a killed command left behind", async () => {
    const execution = await startVerification();
    const browserPid = await orphanBrowser("sign-in");

    const stopped = await run("verify", {}, ["stop"]).finished;

    expect(stopped).toMatchObject({ code: 0 });
    expect(() => process.kill(browserPid, 0)).toThrow("ESRCH");
    await expectCleanedUp(execution);
  }, 20_000);

  it.each(["//example.com", "/\\example.com"])(
    "refuses to look at %s, which is outside the app",
    async (target) => {
      const refused = await run("verify", {}, ["look", target]).finished;

      expect(refused).toMatchObject({
        code: 1,
        output: expect.stringContaining("Give a path in the app") as string,
      });
    },
  );

  it("does not credit a commit when changes were undone during a check", async () => {
    const execution = await startVerification();
    const features = path.join(
      directory,
      ".agents/skills/verify-sanbi/features",
    );
    await mkdir(features, { recursive: true });
    await writeFile(
      path.join(features, "example.md"),
      "# Example\n\n## Sub-features\n\n- `first` works.\n\n## Gotchas\n",
    );
    const change = path.join(directory, "uncommitted-change");
    await writeFile(change, "");
    // Reports the change once, as if it was undone while the check ran.
    await writeFile(
      path.join(directory, "bin", "git"),
      `#!/usr/bin/env node
const fs = require("node:fs");
const change = ${JSON.stringify(change)};
if (process.argv[2] === "rev-parse") {
  console.log("a".repeat(40));
} else if (fs.existsSync(change)) {
  fs.rmSync(change);
  console.log(" M src/example.ts");
}
`,
      { mode: 0o700 },
    );

    await run("verify", {}, ["check", "example"]).finished;

    const evidence = path.join(execution.runDirectory, "evidence");
    const checked = (await readdir(evidence)).find((name) =>
      name.endsWith("-example"),
    );
    const report = JSON.parse(
      await readFile(path.join(evidence, checked!, "report.json"), "utf8"),
    ) as { dirty: boolean };
    expect(report.dirty).toBe(true);

    await run("verify", {}, ["stop"]).finished;
    await execution.finished;
  }, 20_000);

  describe("share", () => {
    const commit = "a".repeat(40);
    const feature = "create-song";
    const screen = `desktop/${feature}-1-result`;
    const recording = "recordings/desktop-1.webm";

    const saveEvidence = async ({
      dirty = false,
      structure = "- heading",
      showedPrivateText = false,
      recordingFile = recording,
      failure = undefined as string | undefined,
    } = {}) => {
      const evidence = path.join(
        directory,
        ".e2e-runs",
        "b".repeat(32),
        "evidence",
        `2026-01-01T00-00-00-000Z-${feature}`,
      );
      await mkdir(path.join(evidence, "desktop"), { recursive: true });
      await writeFile(path.join(evidence, `${screen}.aria.txt`), structure);
      await writeFile(
        path.join(evidence, "report.json"),
        JSON.stringify({
          title: "Create a song",
          commit,
          dirty,
          checkedAt: "2026-01-01T00:00:00.000Z",
          result: "VERIFIED",
          outcomes: [
            {
              id: feature,
              description: "saves the song.",
              viewport: "desktop",
              status: failure ? "failed" : "verified",
              detail: failure,
              evidence: [`${screen}.png`, `${screen}.aria.txt`],
            },
          ],
          problems: [],
          runtimeErrors: [],
          recordings: [
            { journey: "a song", viewport: "desktop", file: recordingFile },
          ],
          showedPrivateText,
        }),
      );
      return evidence;
    };

    /** Shares through a stand-in for gh, and returns what it was asked to post. */
    const share = async (pullRequestCommit = commit) => {
      const log = path.join(directory, "gh.log");
      await writeFile(
        path.join(directory, "bin", "gh"),
        `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[1] === "view") {
  console.log("${pullRequestCommit}");
} else {
  require("node:fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(args));
}
`,
        { mode: 0o700 },
      );
      const { code } = await run("verify", {}, ["share", "12", feature])
        .finished;
      const posted = await readFile(log, "utf8").catch(() => undefined);
      return {
        code,
        posted: posted ? (JSON.parse(posted) as string[]) : undefined,
      };
    };

    it("uploads only screenshots and recordings", async () => {
      const evidence = await saveEvidence();

      const { code, posted } = await share();

      expect(code).toBe(0);
      expect(posted?.filter((_, i) => posted[i - 1] === "--attach")).toEqual([
        recording,
        `${screen}.png`,
      ]);
      const comment = await readFile(path.join(evidence, "comment.md"), "utf8");
      expect(comment).toContain(`(${recording})`);
      expect(comment).toContain(`(${screen}.png)`);
      expect(comment).toContain(commit);
    });

    it("ignores a report that was never finished", async () => {
      const evidence = await saveEvidence();
      const unfinished = path.join(
        path.dirname(evidence),
        `2026-01-02T00-00-00-000Z-${feature}`,
      );
      await mkdir(unfinished);
      await writeFile(path.join(unfinished, "report.json"), '{"title":');

      const { code, posted } = await share();

      expect(code).toBe(0);
      expect(posted).toContain(recording);
    });

    it("says why a check failed", async () => {
      const failure = "Expected the song to be saved";
      const evidence = await saveEvidence({ failure });

      await expect(share()).resolves.toMatchObject({ code: 0 });

      await expect(
        readFile(path.join(evidence, "comment.md"), "utf8"),
      ).resolves.toContain(failure);
    });

    it.each([
      ["an older commit", {}, "c".repeat(40)],
      ["uncommitted changes", { dirty: true }, commit],
      ["private text on screen", { structure: "- text: [redacted]" }, commit],
      ["private text in a recording", { showedPrivateText: true }, commit],
      [
        "a file outside the evidence",
        { recordingFile: "../../../.env.e2e" },
        commit,
      ],
    ])("posts nothing for %s", async (_, evidence, pullRequestCommit) => {
      await saveEvidence(evidence);

      await expect(share(pullRequestCommit)).resolves.toEqual({
        code: 1,
        posted: undefined,
      });
    });
  });

  it("finishes the cleanup after the runner is killed", async () => {
    const execution = await startVerification();
    execution.child.kill("SIGKILL");
    await once(execution.child, "exit");

    const stopped = await run("verify", {}, ["stop"]).finished;

    expect(stopped).toMatchObject({ code: 0 });
    await expectCleanedUp(execution);
  }, 20_000);
});
