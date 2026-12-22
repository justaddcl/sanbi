import {
  type BrowserContext,
  type BrowserContextOptions,
  devices,
  type Page,
} from "@playwright/test";
import { writeFile } from "node:fs/promises";

import { redact, type ViewportName, viewports } from "./report";

const HTTP_ERROR_STATUS = 400;
const MAX_ERROR_LENGTH = 500;
const LOADING_TIMEOUT_MS = 3_000;

export const getViewportOptions = (
  viewport: ViewportName,
): BrowserContextOptions => {
  return {
    ...devices[viewport === "mobile" ? "Pixel 5" : "Desktop Chrome"],
    viewport: viewports[viewport],
    screen: viewports[viewport],
  };
};

export const redactEvidence = (text: string) =>
  redact(text, [
    process.env.E2E_CLERK_USER_EMAIL ?? "",
    process.env.E2E_CLERK_USER_ID ?? "",
  ]);

/** Collects what a user would see in the console and network panels. */
export const collectRuntimeErrors = (context: BrowserContext) => {
  const errors = new Set<string>();
  const add = (text: string) =>
    errors.add(
      redactEvidence(text).replace(/\s+/g, " ").slice(0, MAX_ERROR_LENGTH),
    );

  context.on("console", (message) => {
    if (message.type() === "error") {
      add(`console: ${message.text()}`);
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
