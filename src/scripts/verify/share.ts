import { execFileSync } from "node:child_process";
import { globSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import {
  type EvidenceSection,
  isEvidenceComment,
  renderEvidenceComment,
  updateEvidenceComment,
} from "./evidenceComment";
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

/** Writes one feature's evidence, and lists the only files to upload with it. */
const buildEvidence = (report: EvidenceReport) => {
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
  // Error text comes from the app, so keep it from being read as Markdown or
  // as one of the hidden markers in the comment.
  const quote = (text: string) =>
    `\`${text.replaceAll("`", "'").replaceAll("<!--", "<! --").replace(/\s+/g, " ")}\``;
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

  return {
    body,
    files,
    summary: `${report.result}, ${verified.length} of ${outcomes.length} checks`,
  };
};

/** Returns nothing for a report that an interrupted check left unfinished. */
export const readReport = async (file: string) => {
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
export const findPrivateScreen = async (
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

/** Finds a feature's evidence, and refuses any that should not be public. */
const prepareEvidence = async (
  pullRequest: string,
  feature: string,
  commit: string,
) => {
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
  return { feature, directory, report, ...buildEvidence(report) };
};

const pullRequestSchema = z.object({
  headRefOid: z.string(),
  comments: z.array(
    z.object({
      body: z.string(),
      url: z.string(),
      viewerDidAuthor: z.boolean(),
    }),
  ),
});

/** Runs gh and returns what it prints. Its errors go to the terminal. */
const gh = (args: string[], options: { cwd?: string; input?: string } = {}) =>
  execFileSync("gh", args, {
    ...options,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });

/** The most files that gh uploads with one comment. */
const MAX_ATTACHMENTS = 50;

/** Reads the ID from the end of a comment's URL. */
const getCommentId = (text: string) => /#issuecomment-(\d+)/.exec(text)?.[1];

/** The comment's API path. gh fills in the owner and repository. */
const getCommentPath = (id: string) =>
  `repos/{owner}/{repo}/issues/comments/${id}`;

/** Tries every comment, and returns the IDs of any that are still there. */
const deleteComments = (ids: string[]) =>
  ids.filter((id) => {
    try {
      gh(["api", getCommentPath(id), "--method", "DELETE"]);
      return false;
    } catch {
      return true;
    }
  });

/**
 * Puts features' evidence in the pull request's one evidence comment. The first
 * feature is shown open. Returns false if a temporary comment was left behind.
 */
export const shareEvidence = async (
  pullRequest: string,
  features: string[],
) => {
  const { headRefOid: commit, comments } = pullRequestSchema.parse(
    JSON.parse(
      gh(["pr", "view", pullRequest, "--json", "headRefOid,comments"]),
    ),
  );
  // Check every feature before anything becomes public.
  const evidence = await Promise.all(
    features.map((feature) => prepareEvidence(pullRequest, feature, commit)),
  );
  // Anyone can comment on a public repository, so only trust our own.
  const existing = comments.find(
    ({ body, viewerDidAuthor }) => viewerDidAuthor && isEvidenceComment(body),
  );
  let evidenceId = existing && getCommentId(existing.url);
  if (existing && !evidenceId) {
    throw new Error(`Could not read the comment ID from ${existing.url}.`);
  }

  // gh can only upload files as part of a comment, so each feature is posted as
  // one or more to get its links. The first becomes the evidence comment if there is
  // none yet, and the others are deleted.
  const temporaryIds: string[] = [];
  const upload = async ({
    feature,
    directory,
    report,
    body,
    files,
    summary,
  }: (typeof evidence)[number]): Promise<EvidenceSection> => {
    let linked = body;
    for (
      let start = 0;
      start === 0 || start < files.length;
      start += MAX_ATTACHMENTS
    ) {
      const batch = files.slice(start, start + MAX_ATTACHMENTS);
      await writeFile(path.join(directory, "comment.md"), linked);
      let output = "";
      try {
        output = gh(
          [
            "pr",
            "comment",
            pullRequest,
            "--body-file",
            "comment.md",
            ...batch.flatMap((file) => ["--attach", file]),
          ],
          { cwd: directory },
        );
      } catch (error) {
        // gh still posts the comment when only some of the files upload.
        output = (error as { stdout?: string }).stdout ?? "";
        throw error;
      } finally {
        const id = getCommentId(output);
        if (id) {
          temporaryIds.push(id);
        }
      }
      const id = getCommentId(output);
      if (!id) {
        throw new Error(`gh did not say where it posted ${feature}.`);
      }
      // The files in this batch are now links, and the rest are still paths.
      linked = gh(["api", getCommentPath(id), "--jq", ".body"]).trim();
    }
    const { title, checkedAt } = report;
    return {
      feature,
      title,
      summary,
      commit,
      checkedAt,
      body: linked,
    };
  };

  let leftBehind: string[] = [];
  try {
    const sections: EvidenceSection[] = [];
    for (const item of evidence) {
      sections.push(await upload(item));
    }
    const target = evidenceId ?? temporaryIds[0]!;
    const url = gh(
      [
        "api",
        getCommentPath(target),
        "--method",
        "PATCH",
        "--input",
        "-",
        "--jq",
        ".html_url",
      ],
      {
        input: JSON.stringify({
          body: renderEvidenceComment(
            updateEvidenceComment(existing?.body, sections),
            commit,
          ),
        }),
      },
    ).trim();
    evidenceId = target;
    console.log(`Evidence: ${url}`);
  } finally {
    leftBehind = deleteComments(temporaryIds.filter((id) => id !== evidenceId));
    if (leftBehind.length > 0) {
      console.error(
        `Could not delete these temporary comments on #${pullRequest}. Delete them by hand: ${leftBehind.map((id) => `#issuecomment-${id}`).join(", ")}`,
      );
    }
  }
  return leftBehind.length === 0;
};
