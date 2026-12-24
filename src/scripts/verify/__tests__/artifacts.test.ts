/** @jest-environment node */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { copyPublicEvidence } from "../artifacts";
import { REDACTED } from "../report";

const screenshot = "desktop/example-1-failure.png";
const snapshot = "desktop/example-1-failure.aria.txt";
const passed = "desktop/passed-1-result.png";
const linkTo = (file: string) => `[${file}](${file})`;

describe("copyPublicEvidence", () => {
  let directory: string;
  let target: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "evidence-"));
    target = path.join(directory, "public");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const writeEvidence = async ({
    showedPrivateText = false,
    screenText = "a page",
  } = {}) => {
    const outcome = { id: "example", description: "", viewport: "desktop" };
    await mkdir(path.join(directory, "desktop"));
    for (const file of [screenshot, passed]) {
      await writeFile(path.join(directory, file), "");
    }
    await writeFile(path.join(directory, snapshot), screenText);
    await writeFile(
      path.join(directory, "report.md"),
      `# Example\n${linkTo(passed)}, ${linkTo(screenshot)}`,
    );
    await writeFile(
      path.join(directory, "report.json"),
      JSON.stringify({
        title: "Example",
        commit: "abc",
        dirty: false,
        checkedAt: "2026-01-01T00:00:00.000Z",
        result: "FAILED",
        outcomes: [
          { ...outcome, status: "failed", evidence: [screenshot, snapshot] },
          { ...outcome, status: "verified", evidence: [passed] },
        ],
        problems: [],
        runtimeErrors: [],
        recordings: [],
        showedPrivateText,
      }),
    );
  };

  const isCopied = (file: string) => existsSync(path.join(target, file));
  const readPublicReport = () =>
    readFile(path.join(target, "report.md"), "utf8");

  it("keeps the report and the screens of what failed", async () => {
    await writeEvidence();

    await copyPublicEvidence(directory, target);

    expect(["report.md", screenshot, snapshot].every(isCopied)).toBe(true);
    expect(isCopied(passed)).toBe(false);
  });

  it("links only to the screens it kept", async () => {
    await writeEvidence();

    await copyPublicEvidence(directory, target);

    const report = await readPublicReport();
    expect(report).toContain(linkTo(screenshot));
    expect(report).toContain(passed);
    expect(report).not.toContain(linkTo(passed));
  });

  it("fails when the report cannot be read", async () => {
    await writeEvidence();
    await writeFile(path.join(directory, "report.json"), "{}");

    await expect(copyPublicEvidence(directory, target)).rejects.toThrow(
      "could not be published",
    );
  });

  it.each([
    ["a recording showed the test account", { showedPrivateText: true }],
    ["private text was removed from a screen", { screenText: REDACTED }],
  ])("keeps no screens when %s", async (_, evidence) => {
    await writeEvidence(evidence);

    await copyPublicEvidence(directory, target);

    expect(isCopied("report.md")).toBe(true);
    expect([screenshot, snapshot].some(isCopied)).toBe(false);
    expect(await readPublicReport()).not.toContain(linkTo(screenshot));
  });
});
