import {
  GREPTILE_LOGIN,
  GREPTILE_PASSING_SCORE,
  pass,
  refuse,
  REPOSITORY_NAME,
  type Verdict,
} from "./policy";
import { type Edit, type Review } from "./schemas";

const SECTION_OPEN = "<!-- greptile_comment -->";
const SECTION_CLOSE = "<!-- /greptile_comment -->";
const SECTION = new RegExp(`${SECTION_OPEN}[\\s\\S]*?${SECTION_CLOSE}`, "g");
const SCORE = /<!-- greptile_confidence_score:(\d+) -->/g;
const REVIEWED = "Last reviewed commit:";
/** The footer of Greptile's section, on one line. */
const FOOTER = /^<sub>Reviews \(\d+\).*Last reviewed commit:.*$/gm;
const COMMIT_LINK = new RegExp(
  `\\(https://github\\.com/${REPOSITORY_NAME}/commit/([0-9a-f]{40})\\)`,
  "g",
);

const isGreptile = (actor: Review["author"]) =>
  actor?.__typename === "Bot" && actor.login === GREPTILE_LOGIN;

const getScores = (text: string) =>
  [...text.matchAll(SCORE)].map((match) => Number(match[1]));

const count = (text: string, part: string) => text.split(part).length - 1;

/** The commits linked from the footer lines, which should be exactly one. */
const getReviewedCommits = (section: string) =>
  [...section.matchAll(FOOTER)].flatMap(([line]) =>
    [...line.matchAll(COMMIT_LINK)].map((match) => match[1]),
  );

export const checkGreptileApproval = (
  reviews: Review[],
  head: string,
): Verdict => {
  const latest = reviews
    .filter(({ author, state }) => isGreptile(author) && state !== "PENDING")
    .sort((a, b) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""))
    .at(-1);
  if (!latest) {
    return refuse("Greptile has not reviewed it");
  }
  if (latest.state !== "APPROVED") {
    return refuse(`Greptile's latest review is ${latest.state}, not APPROVED`);
  }
  if (latest.commit?.oid !== head) {
    return refuse(
      `Greptile approved ${latest.commit?.oid ?? "an unknown commit"}, not the head commit ${head}`,
    );
  }
  return pass(`approved ${head}`);
};

/** Whether this version of the description says the head commit scored 5. */
const claimsPassingScore = ({ diff }: Edit, head: string) =>
  [...(diff ?? "").matchAll(SECTION)].some(
    ([section]) =>
      getScores(section).includes(GREPTILE_PASSING_SCORE) &&
      getReviewedCommits(section).includes(head),
  );

/**
 * Reads the score from Greptile's own newest edit of the description, because
 * anyone with write access can change the description afterwards. The score
 * belongs to the head commit only if the same section names that commit.
 */
export const checkGreptileScore = (edits: Edit[], head: string): Verdict => {
  if (
    edits.some(({ deletedAt, diff }) => deletedAt !== null || diff === null)
  ) {
    return refuse(
      "a version of the description was deleted, so who wrote the score cannot be shown",
    );
  }
  // Oldest first. At the same second, assume someone else's edit came first.
  const versions = [...edits].sort(
    (a, b) =>
      Date.parse(a.editedAt) - Date.parse(b.editedAt) ||
      Number(isGreptile(a.editor)) - Number(isGreptile(b.editor)),
  );
  const newest = versions.filter(({ editor }) => isGreptile(editor)).at(-1);
  if (!newest) {
    return refuse("Greptile has not written to the description");
  }
  const text = newest.diff ?? "";
  const [section, ...otherSections] = text.match(SECTION) ?? [];
  const [score, ...otherScores] = getScores(text);
  if (
    !section ||
    otherSections.length > 0 ||
    count(text, SECTION_OPEN) !== 1 ||
    count(text, SECTION_CLOSE) !== 1 ||
    score === undefined ||
    otherScores.length > 0 ||
    getScores(section).length !== 1
  ) {
    return refuse(
      "Greptile's newest edit does not hold exactly one section with one score",
    );
  }
  const [reviewed, ...otherReviewed] = getReviewedCommits(section);
  if (!reviewed || otherReviewed.length > 0 || count(text, REVIEWED) !== 1) {
    return refuse(
      "Greptile's newest edit does not name exactly one reviewed commit in its section",
    );
  }
  const problems = [
    score !== GREPTILE_PASSING_SCORE &&
      `Greptile scored it ${score}, not ${GREPTILE_PASSING_SCORE}`,
    reviewed !== head &&
      `the score is for ${reviewed}, not the head commit ${head}`,
  ].filter((problem) => typeof problem === "string");
  if (problems.length > 0) {
    return refuse(problems.join("; "));
  }
  // Greptile could carry over text that someone else had already changed.
  const first = versions.find((edit) => claimsPassingScore(edit, head));
  if (!first || !isGreptile(first.editor)) {
    return refuse(
      `someone other than Greptile wrote the score of ${GREPTILE_PASSING_SCORE} for this commit first`,
    );
  }
  return pass(`${score}/5 for ${head}, from Greptile's own edit`);
};
