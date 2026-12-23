import { defineConfig } from "@playwright/test";
import path from "node:path";

import { getViewportOptions } from "../../../src/scripts/verify/browser";
import { viewportNames, viewports } from "../../../src/scripts/verify/report";

const {
  DATABASE_URL,
  PLAYWRIGHT_BASE_URL,
  SANBI_E2E,
  SANBI_E2E_AUTH_FILE,
  SANBI_E2E_OUTPUT_DIR,
  SANBI_VERIFY_EVIDENCE_DIR,
} = process.env;

// Journeys truncate the database they are pointed at, so it must be the local
// one that was created for the run whose private directory is in use.
const database = URL.parse(DATABASE_URL ?? "");
const runId = path.basename(path.dirname(SANBI_E2E_OUTPUT_DIR ?? ""));
if (
  !database ||
  !["postgres:", "postgresql:"].includes(database.protocol) ||
  // Query parameters can override the database in the path.
  database.search ||
  !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
  !/^[a-f0-9]{32}$/.test(runId) ||
  database.pathname !== `/sanbi_e2e_${runId}` ||
  SANBI_E2E !== "1" ||
  !PLAYWRIGHT_BASE_URL ||
  !SANBI_E2E_OUTPUT_DIR ||
  !SANBI_VERIFY_EVIDENCE_DIR
) {
  throw new Error("Run journeys with pnpm verify:sanbi check <feature>.");
}

// Recordings are for people watching a proof. CircleCI runs the same checks
// without them.
const recording = !process.env.CI;

export default defineConfig({
  testDir: "./journeys",
  testMatch: /.*\.journey\.ts/,
  outputDir: path.join(SANBI_E2E_OUTPUT_DIR, "journeys"),
  workers: 1,
  forbidOnly: true,
  quiet: true,
  reporter: recording
    ? [["list"]]
    : [["../../../src/scripts/verify/ciReporter.ts"]],
  timeout: 240_000,
  // The dev server compiles a page the first time it is opened.
  expect: { timeout: 15_000 },
  use: {
    baseURL: PLAYWRIGHT_BASE_URL,
    storageState: SANBI_E2E_AUTH_FILE,
    actionTimeout: 15_000,
    // Traces record cookies and tokens. Screenshots are saved by the journeys.
    trace: "off",
    screenshot: "off",
  },
  projects: viewportNames.map((name) => ({
    name,
    use: {
      ...getViewportOptions(name),
      video: recording
        ? {
            mode: "on",
            size: viewports[name],
            // Outlines and names each target before the action. The label is
            // gone again before the action happens, so screenshots never
            // include it.
            show: {
              actions: { duration: 1_000, position: "top", fontSize: 16 },
            },
          }
        : "off",
      // Leaves time to see what each action did. CircleCI keeps it too, because
      // a journey can depend on the pause.
      launchOptions: { slowMo: 800 },
    },
  })),
});
