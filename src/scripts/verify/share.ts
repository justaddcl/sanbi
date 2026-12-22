import { execFileSync } from "node:child_process";
import { globSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { REDACTED, viewportNames } from "./report";
import { RUNS_DIRECTORY } from "./runs";

const viewportSchema = z.enum(viewportNames);

/** Keeps an edited report from uploading anything outside its own folder. */
const evidenceFileSchema = z
  .string()
  .regex(/^(?:desktop|mobile|recordings)\/[a-z0-9-]+\.(?:png|aria\.txt|webm)$/);

const evidenceReportSchema = z.object({
  title: z.string(),
  commit: z.string(),
  /** True unless the code matched the commit for the whole check. */
  dirty: z.boolean(),
  checkedAt: z.string(),
  result: z.enum(["VERIFIED", "FAILED", "INCOMPLETE"]),
  outcomes: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      viewport: viewportSchema,
      status: z.enum(["verified", "failed", "not verified"]),
      detail: z.string().optional(),
      evidence: z.array(evidenceFileSchema),
    }),
  ),
  problems: z.array(z.string()),
  runtimeErrors: z.array(z.string()),
  recordings: z.array(
    z.object({
      journey: z.string(),
      viewport: viewportSchema,
      file: evidenceFileSchema,
    }),
  ),
  showedPrivateText: z.boolean(),
});

export type EvidenceReport = z.infer<typeof evidenceReportSchema>;

const isScreenshot = (file: string) => file.endsWith(".png");

/** Writes the PR comment, and lists the only files that may be uploaded. */
export const buildEvidenceComment = (report: EvidenceReport) => {
  const { outcomes, recordings } = report;
  const files = [
    ...recordings.map(({ file }) => file),
    ...outcomes.flatMap(({ evidence }) => evidence.filter(isScreenshot)),
  ];
  const ids = [...new Set(outcomes.map(({ id }) => id))];
  const verified = outcomes.filter(({ status }) => status === "verified");

  const list = (heading: string, lines: string[]) =>
    lines.length > 0
      ? [`**${heading}**`, "", ...lines.map((line) => `- ${line}`), ""]
      : [];
  // Error text comes from the app, so keep it from being read as Markdown.
  const quote = (text: string) =>
    `\`${text.replaceAll("`", "'").replace(/\s+/g, " ")}\``;
  const describe = (status: EvidenceReport["outcomes"][number]["status"]) =>
    outcomes
      .filter((outcome) => outcome.status === status)
      .map(
        ({ id, viewport, description, detail }) =>
          `\`${id}\` (${viewport}) ${description}${detail ? `\n  - ${quote(detail)}` : ""}`,
      );

  /** Puts the same moment at each size side by side. */
  const table = (id: string, pick: (screens: string[]) => string[]) => {
    const columns = viewportNames.map((viewport) =>
      pick(
        outcomes
          .find((outcome) => outcome.id === id && outcome.viewport === viewport)
          ?.evidence.filter(isScreenshot) ?? [],
      ),
    );
    const rows = Math.max(...columns.map((column) => column.length));
    return rows === 0
      ? []
      : [
          `| ${viewportNames.join(" | ")} |`,
          `| ${viewportNames.map(() => "---").join(" | ")} |`,
          ...Array.from({ length: rows }, (_, row) => {
            const cells = columns.map((column) =>
              column[row]
                ? `![${path.basename(column[row], ".png")}](${column[row]})`
                : "",
            );
            return `| ${cells.join(" | ")} |`;
          }),
          "",
        ];
  };
  const steps = ids.flatMap((id) => {
    const rows = table(id, (screens) => screens.slice(0, -1));
    return rows.length > 0 ? [`\`${id}\``, "", ...rows] : [];
  });

  const body = [
    `### ${report.title}: ${report.result}`,
    "",
    `${verified.length} of ${outcomes.length} checks verified in the real app on ${report.commit}, at ${report.checkedAt}.`,
    "",
    ...list("Failed", [...describe("failed"), ...report.problems.map(quote)]),
    ...list("Not verified", describe("not verified")),
    ...list("Console and network errors", report.runtimeErrors.map(quote)),
    ...(recordings.length > 0
      ? ["#### Recordings", ""]
      : ["No recordings were saved.", ""]),
    // GitHub shows a player only when the video is alone in its paragraph.
    ...recordings.flatMap(({ journey, viewport, file }) => [
      `${journey} (${viewport})`,
      "",
      `![](${file})`,
      "",
    ]),
    "#### Results",
    "",
    ...ids.flatMap((id) => [
      `\`${id}\` ${outcomes.find((outcome) => outcome.id === id)?.description}`,
      "",
      ...table(id, (screens) => screens.slice(-1)),
    ]),
    ...(steps.length > 0
      ? [
          "<details>",
          "<summary>Steps before each result</summary>",
          "",
          ...steps,
          "</details>",
          "",
        ]
      : []),
  ].join("\n");

  return { body, files };
};

/** Returns nothing for a report that an interrupted check left unfinished. */
const readReport = async (file: string) => {
  try {
    return evidenceReportSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    return undefined;
  }
};

const findReport = async (feature: string, commit: string) => {
  const files = globSync(
    path.join(RUNS_DIRECTORY, "*", "evidence", `*Z-${feature}`, "report.json"),
  );
  const reports = await Promise.all(
    files.map(async (file) => ({
      directory: path.dirname(file),
      report: await readReport(file),
    })),
  );
  return reports
    .flatMap(({ directory, report }) =>
      report?.commit === commit && !report.dirty ? [{ directory, report }] : [],
    )
    .sort((a, b) => a.report.checkedAt.localeCompare(b.report.checkedAt))
    .at(-1);
};

/** Text evidence is redacted, but the same words stay readable in pixels. */
const findPrivateScreen = async (
  directory: string,
  { outcomes }: EvidenceReport,
) => {
  for (const file of outcomes.flatMap(({ evidence }) => evidence)) {
    if (!file.endsWith(".aria.txt")) {
      continue;
    }
    const text = await readFile(path.join(directory, file), "utf8");
    // Query strings are always removed from links, which screens do not show.
    if (text.replaceAll(`?${REDACTED}`, "").includes(REDACTED)) {
      return file;
    }
  }
  return undefined;
};

/** Posts a feature's evidence on a pull request. */
export const shareEvidence = async (pullRequest: string, feature: string) => {
  const commit = execFileSync(
    "gh",
    ["pr", "view", pullRequest, "--json", "headRefOid", "--jq", ".headRefOid"],
    { encoding: "utf8" },
  ).trim();
  const found = await findReport(feature, commit);
  if (!found) {
    throw new Error(
      `No report for ${feature} on ${commit}, the latest commit of #${pullRequest}, with the code unchanged throughout. Commit, push, restart the app, then run check again.`,
    );
  }
  const { directory, report } = found;
  if (report.showedPrivateText) {
    throw new Error(
      `The recordings in ${directory} show the test account's email or ID. Nothing was uploaded.`,
    );
  }
  const privateScreen = await findPrivateScreen(directory, report);
  if (privateScreen) {
    throw new Error(
      `${path.join(directory, privateScreen)} had private text removed, so its screenshot may show it. Nothing was uploaded.`,
    );
  }
  const { body, files } = buildEvidenceComment(report);
  await writeFile(path.join(directory, "comment.md"), body);
  execFileSync(
    "gh",
    [
      "pr",
      "comment",
      pullRequest,
      "--body-file",
      "comment.md",
      ...files.flatMap((file) => ["--attach", file]),
    ],
    { cwd: directory, stdio: "inherit" },
  );
};
