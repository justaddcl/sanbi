import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { findPrivateScreen, readReport } from "./share";

/**
 * Copies what a person needs to diagnose a check to a folder that is safe to
 * publish. Screenshots follow the rule that `share` applies before uploading.
 */
export const copyPublicEvidence = async (directory: string, target: string) => {
  const report = await readReport(path.join(directory, "report.json"));
  if (!report) {
    return;
  }
  await mkdir(target, { recursive: true });
  await copyFile(
    path.join(directory, "report.md"),
    path.join(target, "report.md"),
  );
  const files = report.outcomes
    .filter(({ status }) => status !== "verified")
    .flatMap(({ evidence }) => evidence);
  if (files.length === 0) {
    return;
  }
  if (
    report.showedPrivateText ||
    (await findPrivateScreen(directory, report))
  ) {
    await writeFile(
      path.join(target, "screenshots-withheld.txt"),
      "The test account's details may be visible, so no screenshots were kept.\n",
    );
    return;
  }
  for (const file of files) {
    await mkdir(path.dirname(path.join(target, file)), { recursive: true });
    await copyFile(path.join(directory, file), path.join(target, file));
  }
};
