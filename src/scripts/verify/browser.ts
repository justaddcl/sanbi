import {
  type BrowserContext,
  type BrowserContextOptions,
  devices,
  type Page,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { z } from "zod";

import { redact, type ViewportName, viewports } from "./report";

const HTTP_ERROR_STATUS = 400;
const MAX_ERROR_LENGTH = 500;
const LOADING_TIMEOUT_MS = 3_000;
const MIN_SESSION_VALUE_LENGTH = 12;

const storageStateSchema = z.object({
  cookies: z.array(z.object({ value: z.string() })),
});

export const getViewportOptions = (
  viewport: ViewportName,
): BrowserContextOptions => {
  return {
    ...devices[viewport === "mobile" ? "Pixel 5" : "Desktop Chrome"],
    viewport: viewports[viewport],
    screen: viewports[viewport],
  };
};

const readSessionValues = () => {
  const authFile = process.env.SANBI_E2E_AUTH_FILE;
  if (!authFile) {
    return [];
  }
  const { cookies } = storageStateSchema.parse(
    JSON.parse(readFileSync(authFile, "utf8")),
  );
  // Short values such as "1" are flags, and would match unrelated text.
  return cookies
    .map(({ value }) => value)
    .filter((value) => value.length >= MIN_SESSION_VALUE_LENGTH);
};

let sessionValues: string[] | undefined;

// Read once, because stopping the app deletes the file.
const getSessionValues = () => (sessionValues ??= readSessionValues());

export const redactEvidence = (text: string) =>
  redact(text, [
    ...getSessionValues(),
    process.env.CLERK_SECRET_KEY ?? "",
    process.env.E2E_CLERK_USER_EMAIL ?? "",
    process.env.E2E_CLERK_USER_ID ?? "",
  ]);

/**
 * Collects what a user would see in the console and network panels, except what
 * `isExpected` accepts.
 */
export const collectRuntimeErrors = (
  context: BrowserContext,
  isExpected: (error: string, url?: string) => boolean = () => false,
) => {
  getSessionValues();
  const errors = new Set<string>();
  const add = (text: string, url?: string) => {
    const error = redactEvidence(text).replace(/\s+/g, " ");
    if (!isExpected(error, url)) {
      errors.add(error.slice(0, MAX_ERROR_LENGTH));
    }
  };

  context.on("console", (message) => {
    if (message.type() === "error") {
      add(`console: ${message.text()}`, message.location().url);
    }
  });
  context.on("weberror", (error) => {
    add(`uncaught: ${error.error().message}`);
  });
  context.on("response", (response) => {
    if (response.status() >= HTTP_ERROR_STATUS) {
      add(
        `network: ${response.request().method()} ${response.url()} returned ${response.status()}`,
      );
    }
  });
  context.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "failed";
    // The browser cancels in-flight requests on every navigation.
    if (reason !== "net::ERR_ABORTED") {
      add(`network: ${request.method()} ${request.url()} ${reason}`);
    }
  });
  return errors;
};

/**
 * Watches everything a recording can show, not only the captured moments, for
 * the test account's details. Returns whether any have appeared so far.
 */
export const watchForPrivateText = async (context: BrowserContext) => {
  const privateValues = [
    process.env.E2E_CLERK_USER_EMAIL,
    process.env.E2E_CLERK_USER_ID,
  ].flatMap((value) => (value ? [value.toLowerCase()] : []));
  let seen = false;
  await context.exposeBinding("reportPrivateText", () => {
    seen = true;
  });
  await context.addInitScript((values) => {
    const { reportPrivateText } = window as unknown as {
      reportPrivateText: () => void;
    };
    let pageChanged = true;
    const look = () => {
      const fields = document.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement
      >("input, textarea");
      const text = [
        // Slow to read on a large page, so only read it after a change.
        pageChanged ? document.body?.innerText : "",
        // A field can change without an event or a change to the page.
        ...[...fields].flatMap(({ value, placeholder }) => [
          value,
          placeholder,
        ]),
      ]
        .join("\n")
        .toLowerCase();
      pageChanged = false;
      if (values.some((value) => text.includes(value))) {
        reportPrivateText();
      }
      // Every frame, because a recording can show anything that was drawn.
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    new MutationObserver(() => {
      pageChanged = true;
    }).observe(document, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  }, privateValues);
  return () => seen;
};

/** Saves a screenshot and the accessible structure of what is on screen. */
export const capturePage = async (page: Page, basePath: string) => {
  // Prefer a loaded page, but still record one that is stuck loading.
  await page
    .waitForFunction(() => !document.querySelector(".animate-pulse"), null, {
      timeout: LOADING_TIMEOUT_MS,
    })
    .catch(() => undefined);
  await page.screenshot({ path: `${basePath}.png`, animations: "disabled" });
  const structure = await page.locator("body").ariaSnapshot();
  await writeFile(`${basePath}.aria.txt`, redactEvidence(structure) + "\n");
  return [`${basePath}.png`, `${basePath}.aria.txt`];
};
