import {
  expect,
  type Page,
  type Request,
  test as base,
  type TestInfo,
} from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { seedE2eDatabase } from "@server/db/seed-e2e";
import {
  capturePage,
  collectRuntimeErrors,
  redactEvidence,
  watchForPrivateText,
} from "@/scripts/verify/browser";
import { isRefusalError, type Refusal } from "@/scripts/verify/refusals";
import {
  type JourneyResult,
  journeyResultSchema,
  type MappedFeature,
  parseFeatureMap,
} from "@/scripts/verify/report";

type Proof = {
  viewport: JourneyResult["viewport"];
  /**
   * Proves one check from the feature map. Saves what is on screen when the
   * steps pass, and when they fail.
   */
  check: (id: string, steps: () => Promise<void>) => Promise<void>;
  /**
   * Runs steps that make the API refuse a request, which the browser also
   * reports as errors. Accepts only those errors, and fails without a refusal.
   */
  expectRefusal: (
    procedure: Refusal["procedure"],
    steps: () => Promise<void>,
    status?: Refusal["status"],
  ) => Promise<void>;
  /** Saves an extra moment inside a check, such as a filled form. */
  capture: (label: string) => Promise<void>;
};

const evidenceDirectory = process.env.SANBI_VERIFY_EVIDENCE_DIR!;

/** How long a recording stays on a check's title and on each result. */
const TITLE_MS = 2_500;
const RESULT_MS = 1_500;

/** How long after its last answer a page may still ask for something more. */
const QUIET_MS = 500;

const toFileName = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const getError = (testInfo: TestInfo) => {
  const message = testInfo.error?.message;
  return message && redactEvidence(message.replace(/\u001b\[\d+m/g, ""));
};

/** Reads the feature map file that a journey file proves. */
const readFeature = async (journeyFile: string) => {
  const slug = path.basename(journeyFile, ".journey.ts");
  const map = path.join(path.dirname(journeyFile), "../features", `${slug}.md`);
  return parseFeatureMap(slug, await readFile(map, "utf8"));
};

/**
 * Keeps a result on screen before the journey loads another page, and lets the
 * page finish loading. Leaving earlier cancels its API requests, which the app
 * logs as errors that no user caused.
 */
const holdBeforeLeaving = (page: Page) => {
  const loading = new Set<Request>();
  let lastAnswer = 0;
  const finish = (request: Request) => {
    if (loading.delete(request)) {
      lastAnswer = Date.now();
    }
  };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/trpc/")) {
      loading.add(request);
    }
  });
  page.on("requestfinished", finish);
  page.on("requestfailed", finish);

  const hold = async () => {
    if (page.url() !== "about:blank") {
      await page.waitForTimeout(RESULT_MS);
      await expect
        .poll(() => loading.size === 0 && Date.now() - lastAnswer >= QUIET_MS, {
          message: "the page's API requests finish before leaving it",
        })
        .toBe(true);
    }
  };
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (...args) => {
    await hold();
    return goto(...args);
  };
  page.reload = async (...args) => {
    await hold();
    return reload(...args);
  };
};

type RefusalWatch = {
  /** Set only while a journey runs steps that should be refused. */
  expected?: Refusal;
  happened: boolean;
  seen: Set<string>;
};

const createProof = (
  page: Page,
  viewport: JourneyResult["viewport"],
  feature: MappedFeature,
  refusals: RefusalWatch,
) => {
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
    await page.waitForTimeout(RESULT_MS);
  };

  const check: Proof["check"] = async (id, steps) => {
    // Failed until the steps finish, so a timeout is never read as a pass.
    const result = { id, passed: false, evidence: [] };
    checks.push(result);
    const description =
      feature.checks.find((candidate) => candidate.id === id)?.description ??
      id;
    // Tells whoever watches the recording what to look for next.
    await page.screencast.showChapter(
      description.charAt(0).toUpperCase() +
        description.slice(1).replaceAll("`", ""),
      { description: id, duration: TITLE_MS },
    );
    await steps();
    await capture("result");
    result.passed = true;
  };

  const expectRefusal: Proof["expectRefusal"] = async (
    procedure,
    steps,
    status = 403,
  ) => {
    const refusal = { procedure, status };
    refusals.expected = refusal;
    refusals.happened = false;
    await steps();
    refusals.expected = undefined;
    expect(refusals.happened, `${procedure} returned ${status}`).toBe(true);
    refusals.seen.add(`${procedure} returned ${status}`);
  };

  return { proof: { viewport, check, capture, expectRefusal }, checks };
};

type JourneyOptions = {
  /** The signed-in user's role in their organization. */
  role: "admin" | "member" | "owner";
};

/** Every journey starts from the seeded database and a signed-in page. */
export const test = base.extend<JourneyOptions & { proof: Proof }>({
  role: ["admin", { option: true }],
  proof: [
    async ({ context, page, role }, use, testInfo) => {
      await mkdir(path.join(evidenceDirectory, "results"), { recursive: true });
      await seedE2eDatabase({ role });
      // The saved session token lasts about a minute. If it expired between a
      // page and its API calls they would return 401, so make Clerk issue a
      // new one on the first page.
      await context.clearCookies({ name: /^__session/ });
      const viewport = journeyResultSchema.shape.viewport.parse(
        testInfo.project.name,
      );
      const refusals: RefusalWatch = { happened: false, seen: new Set() };
      const runtimeErrors = collectRuntimeErrors(context, (error, url) => {
        const { expected } = refusals;
        if (!expected || !isRefusalError(expected, error, url)) {
          return false;
        }
        refusals.happened ||= error.startsWith("network: ");
        return true;
      });
      const showedPrivateText = await watchForPrivateText(context);
      const { proof, checks } = createProof(
        page,
        viewport,
        await readFeature(testInfo.file),
        refusals,
      );
      holdBeforeLeaving(page);

      await use(proof);

      const passed = testInfo.status === testInfo.expectedStatus;
      if (!passed) {
        await proof.capture("failure").catch(() => undefined);
      }
      const result: JourneyResult = {
        viewport,
        journey: testInfo.title,
        passed,
        error: getError(testInfo),
        checks,
        runtimeErrors: [...runtimeErrors],
        refusals: [...refusals.seen],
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
