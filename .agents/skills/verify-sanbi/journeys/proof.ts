import { type Page, test as base, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { seedE2eDatabase } from "@server/db/seed-e2e";
import {
  capturePage,
  collectRuntimeErrors,
  redactEvidence,
  watchForPrivateText,
} from "@/scripts/verify/browser";
import {
  type JourneyResult,
  journeyResultSchema,
} from "@/scripts/verify/report";

type Proof = {
  viewport: JourneyResult["viewport"];
  /**
   * Proves one check from the feature map. Saves what is on screen when the
   * steps pass, and when they fail.
   */
  check: (id: string, steps: () => Promise<void>) => Promise<void>;
  /** Saves an extra moment inside a check, such as a filled form. */
  capture: (label: string) => Promise<void>;
};

const evidenceDirectory = process.env.SANBI_VERIFY_EVIDENCE_DIR!;

const FINAL_SCREEN_MS = 1_500;

const toFileName = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const getError = (testInfo: TestInfo) => {
  const message = testInfo.error?.message;
  return message && redactEvidence(message.replace(/\u001b\[\d+m/g, ""));
};

const createProof = (page: Page, viewport: JourneyResult["viewport"]) => {
  const checks: JourneyResult["checks"] = [];

  const capture = async (label: string) => {
    const current = checks.at(-1);
    const name = [
      current?.id ?? "outside-checks",
      String((current?.evidence.length ?? 0) / 2 + 1),
      toFileName(label),
    ].join("-");
    const files = await capturePage(
      page,
      path.join(evidenceDirectory, viewport, name),
    );
    current?.evidence.push(
      ...files.map((file) => path.relative(evidenceDirectory, file)),
    );
  };

  const check: Proof["check"] = async (id, steps) => {
    // Failed until the steps finish, so a timeout is never read as a pass.
    const result = { id, passed: false, evidence: [] };
    checks.push(result);
    await steps();
    await capture("result");
    result.passed = true;
  };

  return { proof: { viewport, check, capture }, checks };
};

/** Every journey starts from the seeded database and a signed-in page. */
export const test = base.extend<{ proof: Proof }>({
  proof: [
    async ({ context, page }, use, testInfo) => {
      await mkdir(path.join(evidenceDirectory, "results"), { recursive: true });
      await seedE2eDatabase();
      // The saved session token lasts about a minute. If it expired between a
      // page and its API calls they would return 401, so make Clerk issue a
      // new one on the first page.
      await context.clearCookies({ name: /^__session/ });
      const viewport = journeyResultSchema.shape.viewport.parse(
        testInfo.project.name,
      );
      const runtimeErrors = collectRuntimeErrors(context);
      const showedPrivateText = await watchForPrivateText(context);
      const { proof, checks } = createProof(page, viewport);

      await use(proof);

      const passed = testInfo.status === testInfo.expectedStatus;
      if (!passed) {
        await proof.capture("failure").catch(() => undefined);
      }
      // Keeps the last screen in the recording long enough to read.
      await page.waitForTimeout(FINAL_SCREEN_MS).catch(() => undefined);
      const result: JourneyResult = {
        viewport,
        journey: testInfo.title,
        passed,
        error: getError(testInfo),
        checks,
        runtimeErrors: [...runtimeErrors],
        output: path.basename(testInfo.outputDir),
        showedPrivateText: showedPrivateText(),
      };
      await writeFile(
        path.join(
          evidenceDirectory,
          "results",
          `${viewport}-${toFileName(testInfo.title)}.json`,
        ),
        JSON.stringify(result, null, 2) + "\n",
      );
    },
    { auto: true },
  ],
});

export { expect, type Page } from "@playwright/test";
