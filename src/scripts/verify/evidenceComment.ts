import { z } from "zod";

const MARKER = "<!-- verify-sanbi:evidence -->";
const SECTION_END = "<!-- verify-sanbi:end -->";
const HISTORY_START = "<!-- verify-sanbi:history -->";
const MAX_HISTORY = 50;

const sectionDetailsSchema = z.object({
  feature: z.string(),
  title: z.string(),
  /** The outcome in a few words, such as "VERIFIED, 10 of 10 checks". */
  summary: z.string(),
  commit: z.string(),
  checkedAt: z.string(),
});

export type EvidenceSection = z.infer<typeof sectionDetailsSchema> & {
  body: string;
};

type EvidenceComment = { sections: EvidenceSection[]; history: string[] };

/** Recognizes an evidence comment by its opening marker. */
export const isEvidenceComment = (body: string) => body.startsWith(MARKER);

/** Reads back what `renderEvidenceComment` wrote. */
export const parseEvidenceComment = (text: string): EvidenceComment => {
  // Editing a comment on the website changes its line endings.
  const comment = text.replaceAll("\r\n", "\n");
  const sections = [
    ...comment.matchAll(
      /<!-- verify-sanbi:section (\{.*\}) -->\n([\s\S]*?)\n<!-- verify-sanbi:end -->/g,
    ),
  ].map(([, details = "", body = ""]) => ({
    ...sectionDetailsSchema.parse(JSON.parse(details)),
    body: body.trim(),
  }));
  const [, history = ""] = comment.split(HISTORY_START);
  return {
    sections,
    history: [...history.matchAll(/^- (.+)$/gm)].map(([, line = ""]) => line),
  };
};

/** Writes a result as one line of the history. */
const describe = ({ title, summary, commit, checkedAt }: EvidenceSection) =>
  `${commit} ${title}: ${summary}, at ${checkedAt}`;

/** Replaces the shared features, and keeps the others and the history. */
export const updateEvidenceComment = (
  previous: string | undefined,
  shared: EvidenceSection[],
): EvidenceComment => {
  const { sections, history } = parseEvidenceComment(previous ?? "");
  const replaced = new Set(shared.map(({ feature }) => feature));
  return {
    sections: [
      ...shared,
      ...sections.filter(({ feature }) => !replaced.has(feature)),
    ],
    history: [...new Set([...shared.map(describe), ...history])].slice(
      0,
      MAX_HISTORY,
    ),
  };
};

/** Writes the comment with its first feature open and the rest folded. */
export const renderEvidenceComment = (
  { sections, history }: EvidenceComment,
  latestCommit: string,
) => {
  const getSummary = ({ summary, commit }: EvidenceSection) =>
    commit === latestCommit ? summary : `${summary}, on an earlier commit`;

  return [
    MARKER,
    "### Evidence from the real app",
    "",
    "| Feature | Result | Commit | Checked |",
    "| --- | --- | --- | --- |",
    ...sections.map(
      (section) =>
        `| ${section.title} | ${getSummary(section)} | ${section.commit} | ${section.checkedAt} |`,
    ),
    "",
    "`pnpm verify:sanbi share` updates this comment in place. If the pull request has a newer commit than the one shown, the evidence does not cover it yet.",
    "",
    ...sections.flatMap((section, index) => {
      const { body, ...details } = section;
      // An escaped ">" cannot close the HTML comment that holds the details.
      const data = JSON.stringify(details).replaceAll(">", "\\u003e");
      return [
        index === 0 ? "<details open>" : "<details>",
        `<summary><b>${section.title}</b>: ${getSummary(section)}</summary>`,
        "",
        `<!-- verify-sanbi:section ${data} -->`,
        "",
        body,
        "",
        SECTION_END,
        "</details>",
        "",
      ];
    }),
    "<details>",
    "<summary>History</summary>",
    "",
    HISTORY_START,
    "",
    ...history.map((line) => `- ${line}`),
    "",
    "</details>",
    "",
  ].join("\n");
};
