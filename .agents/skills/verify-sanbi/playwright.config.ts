import { defineConfig } from "@playwright/test";
import path from "node:path";

import { getViewportOptions } from "../../../src/scripts/verify/browser";
import { viewportNames } from "../../../src/scripts/verify/report";

const {
  PLAYWRIGHT_BASE_URL,
  SANBI_E2E,
  SANBI_E2E_AUTH_FILE,
  SANBI_E2E_OUTPUT_DIR,
  SANBI_VERIFY_EVIDENCE_DIR,
} = process.env;

// Journeys truncate the database they are pointed at, so only the command that
// checked the target may run them.
if (
  SANBI_E2E !== "1" ||
  !PLAYWRIGHT_BASE_URL ||
  !SANBI_E2E_OUTPUT_DIR ||
  !SANBI_VERIFY_EVIDENCE_DIR
) {
  throw new Error("Run journeys with pnpm verify:sanbi check <feature>.");
}

export default defineConfig({
  testDir: "./journeys",
  testMatch: /.*\.journey\.ts/,
  outputDir: path.join(SANBI_E2E_OUTPUT_DIR, "journeys"),
  workers: 1,
  forbidOnly: true,
  quiet: true,
  reporter: [["list"]],
  timeout: 60_000,
  // The dev server compiles a page the first time it is opened.
  expect: { timeout: 15_000 },
  use: {
    baseURL: PLAYWRIGHT_BASE_URL,
    storageState: SANBI_E2E_AUTH_FILE,
    actionTimeout: 15_000,
    // Traces and videos record cookies and tokens. Screenshots are saved by
    // the journeys instead.
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: viewportNames.map((name) => ({
    name,
    use: getViewportOptions(name),
  })),
});
