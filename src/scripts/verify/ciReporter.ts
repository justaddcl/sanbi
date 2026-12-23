import {
  type Reporter,
  type TestCase,
  type TestError,
  type TestResult,
} from "@playwright/test/reporter";

import { redactEvidence } from "./browser";

/**
 * CI logs are public, and Playwright's own reporters print errors as they are,
 * so this removes private values from them first.
 */
export default class CiReporter implements Reporter {
  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name;
    const seconds = Math.round(result.duration / 1_000);
    console.log(`${result.status} ${project}: ${test.title} (${seconds}s)`);
    result.errors.forEach((error) => this.onError(error));
  }

  onError(error: TestError) {
    console.log(redactEvidence(error.message ?? error.value ?? ""));
  }

  printsToStdio() {
    return true;
  }
}
