import { type RuleResult } from "./rules";
import { redact, REDACTED } from "../verify/report";

/**
 * The repository is public. Removes credentials, addresses and home folders from
 * the caller's text, and keeps it from being read as Markdown or mentions.
 */
const quote = (text: string) =>
  [
    "```text",
    redact(text.trim())
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, REDACTED)
      .replace(/\/(?:Users|home)\/[^/\s]+/g, REDACTED)
      .replaceAll("`", "'"),
    "```",
  ].join("\n");

type MergeRecord = {
  head: string;
  mergeCommit: string;
  results: RuleResult[];
  breaksConfirmed?: string;
};

/** The comment left on a pull request that this command merged. */
export const renderRecord = ({
  head,
  mergeCommit,
  results,
  breaksConfirmed,
}: MergeRecord) => {
  const text = breaksConfirmed?.trim();
  return [
    `\`pnpm merge:sanbi\` squash merged ${head} as ${mergeCommit}.`,
    "",
    "Rules checked before merging:",
    "",
    ...results.map(({ rule, reason }) =>
      // The caller's text is quoted below instead of inside the list.
      rule === "Deliberate breaks" && text && reason.includes(text)
        ? `- **${rule}.** Reported by the caller below. The command cannot check it.`
        : `- **${rule}.** ${reason}`,
    ),
    ...(text ? ["", "Deliberate breaks, as reported:", "", quote(text)] : []),
  ].join("\n");
};
