import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { findPrivateScreen, readReport } from "./share";

/**
 * Copies what a person needs to diagnose a check to a folder that is safe to
 * publish. Screenshots follow the rule that `share` applies before uploading.
 */
export const copyPublicEvidence = async (directory: string, target: string) => {
  const report = await readReport(path.join(directory, "report.json"));
  if (!report) {
    throw new Error(`The report in ${directory} could not be published.`);
  }
  await mkdir(target, { recursive: true });
  const files = report.outcomes
    .filter(({ status }) => status !== "verified")
    .flatMap(({ evidence }) => evidence);
  const isWithheld =
    files.length > 0 &&
    (report.showedPrivateText || (await findPrivateScreen(directory, report)));
  const published = isWithheld ? [] : files;

  // A link to a file that is not published would be broken, so only its name stays.
  const markdown = report.outcomes
    .flatMap(({ evidence }) => evidence)
    .filter((file) => !published.includes(file))
    .reduce(
      (text, file) => text.replaceAll(`[${file}](${file})`, file),
      await readFile(path.join(directory, "report.md"), "utf8"),
    );
  await writeFile(path.join(target, "report.md"), markdown);

  if (isWithheld) {
    await writeFile(
      path.join(target, "screenshots-withheld.txt"),
      "The test account's details may be visible, so no screenshots were kept.\n",
    );
  }
  for (const file of published) {
    await mkdir(path.dirname(path.join(target, file)), { recursive: true });
    await copyFile(path.join(directory, file), path.join(target, file));
  }
};
