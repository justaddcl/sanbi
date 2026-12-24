import { checkMain, checkOtherChecks, checkRequiredChecks } from "./checks";
import { checkBreaks, checkFiles, type FileChanges } from "./files";
import { type Checkout } from "./git";
import { checkGreptileApproval, checkGreptileScore } from "./greptile";
import {
  BASE_BRANCH,
  pass,
  refuse,
  REPOSITORY_NAME,
  type Verdict,
} from "./policy";
import {
  type Checks,
  type Edit,
  type PullRequest,
  type Review,
  type Thread,
} from "./schemas";

export const checkPullRequestState = ({
  state,
  isDraft,
  baseRefName,
  isCrossRepository,
  headRepository,
  mergeable,
}: PullRequest): Verdict => {
  const problems = [
    state !== "OPEN" && `it is ${state.toLowerCase()}, not open`,
    isDraft && "it is a draft",
    baseRefName !== BASE_BRANCH &&
      `it targets ${baseRefName}, not ${BASE_BRANCH}`,
    (isCrossRepository || headRepository?.nameWithOwner !== REPOSITORY_NAME) &&
      "its branch is not in this repository",
    mergeable === "CONFLICTING" && "it has conflicts",
    // GitHub stops working this out once a pull request is closed or merged.
    state === "OPEN" &&
      mergeable === "UNKNOWN" &&
      "GitHub has not worked out whether it conflicts, so run this again",
  ].filter((problem) => typeof problem === "string");
  return problems.length > 0
    ? refuse(problems.join("; "))
    : pass(
        `open, not a draft, into ${BASE_BRANCH} from this repository, no conflicts`,
      );
};

/**
 * A pull request's own checkout could hold a changed copy of this command. This
 * stops that mistake, but not someone who sets out to get around the rule.
 */
export const checkCheckout = (
  { head, changes }: Checkout,
  mainSha: string,
): Verdict => {
  const problems = [
    head !== mainSha &&
      `the command is running from ${head}, not ${BASE_BRANCH} at ${mainSha}`,
    changes.length > 0 &&
      `its checkout has uncommitted changes to ${changes.map((change) => change.slice(3)).join(", ")}`,
  ].filter((problem) => typeof problem === "string");
  return problems.length > 0
    ? refuse(
        `${problems.join("; ")}; run it from an up to date checkout of ${BASE_BRANCH}`,
      )
    : pass(`running from ${BASE_BRANCH} at ${head} with no local changes`);
};

export type Ratings = {
  risk?: string;
  blastRadius?: string;
  /** The commit whose diff the caller read. */
  reviewed?: string;
};

/**
 * The caller's own reading of the diff, which only they can give. It holds for
 * the commit they read, so a later push needs another reading.
 */
export const checkCallerRatings = (
  { risk, blastRadius, reviewed }: Ratings,
  head: string,
): Verdict => {
  if (risk !== "low" || blastRadius !== "low") {
    return refuse(
      `needs --risk low --blast-radius low from your own reading of the diff, got risk ${risk ?? "not given"} and blast radius ${blastRadius ?? "not given"}`,
    );
  }
  return reviewed === head
    ? pass(`the caller rated risk low and blast radius low for ${head}`)
    : refuse(
        `needs --reviewed with the full ID of the commit you read, got ${reviewed ?? "nothing"}, but the head commit is ${head}`,
      );
};

const RATING_BLOCK =
  /^\*\*Risk:\*\* (Low|Medium|High) · \*\*Blast radius:\*\* (Low|Medium|High)(?:,.*)?$/;

export const checkAuthorRatings = ({ body }: PullRequest): Verdict => {
  // Greptile appends its own section after the author's text.
  const lines = body
    .split("<!-- greptile_comment -->")[0]!
    .split("\n")
    .map((line) => line.trimEnd());
  const first = lines.find((line) => line !== "");
  const match = first ? RATING_BLOCK.exec(first) : null;
  const blocks = lines.filter((line) => line.startsWith("**Risk:**"));
  if (!match || blocks.length !== 1) {
    return refuse("the description does not start with one Risk block");
  }
  const [, risk, blastRadius] = match;
  return risk === "Low" && blastRadius === "Low"
    ? pass("the author rated risk Low and blast radius Low")
    : refuse(`the author rated risk ${risk} and blast radius ${blastRadius}`);
};

export const checkThreads = (threads: Thread[]): Verdict => {
  const open = threads.filter(({ isResolved }) => !isResolved).length;
  return open > 0
    ? refuse(`${open} unresolved`)
    : pass(`none unresolved of ${threads.length}`);
};

/** A comment does not withdraw a request for changes, but an approval does. */
export const checkChangeRequests = (reviews: Review[]): Verdict => {
  const outstanding = reviews.filter(
    (request) =>
      request.state === "CHANGES_REQUESTED" &&
      !reviews.some(
        (review) =>
          review.state === "APPROVED" &&
          request.author !== null &&
          review.author?.login === request.author.login &&
          (review.submittedAt ?? "") > (request.submittedAt ?? ""),
      ),
  );
  const authors = [
    ...new Set(outstanding.map(({ author }) => author?.login ?? "someone")),
  ];
  return authors.length > 0
    ? refuse(`requested by ${authors.join(", ")}`)
    : pass("none outstanding");
};

/** Data that was fetched, or why it could not be. */
export type Source<Value> =
  | { ok: true; value: Value }
  | { ok: false; error: string };

export type Evidence = {
  checkout: Source<Checkout>;
  pullRequest: Source<PullRequest>;
  files: Source<FileChanges>;
  checks: Source<Checks>;
  reviews: Source<Review[]>;
  edits: Source<Edit[]>;
  threads: Source<Thread[]>;
  main: Source<{ sha: string; checks: Checks }>;
};

export type CallerInput = Ratings & { breaksConfirmed?: string };

export type RuleResult = Verdict & { rule: string };

const judge = <Value>(
  source: Source<Value>,
  decide: (value: Value) => Verdict,
) =>
  source.ok
    ? decide(source.value)
    : refuse(`could not be read: ${source.error}`);

/** Every rule is judged, so that one run shows everything that is wrong. */
export const evaluateRules = (
  evidence: Evidence,
  input: CallerInput,
): RuleResult[] => {
  const {
    checkout,
    pullRequest,
    files,
    checks,
    reviews,
    edits,
    threads,
    main,
  } = evidence;
  const judgeHead = <Value>(
    source: Source<Value>,
    decide: (value: Value, head: string) => Verdict,
  ) =>
    judge(pullRequest, ({ headRefOid }) =>
      judge(source, (value) => decide(value, headRefOid)),
    );
  const rules: [string, Verdict][] = [
    [
      "Command checkout",
      judge(main, ({ sha }) =>
        judge(checkout, (value) => checkCheckout(value, sha)),
      ),
    ],
    ["Pull request", judge(pullRequest, checkPullRequestState)],
    [
      "Your ratings",
      judge(pullRequest, ({ headRefOid }) =>
        checkCallerRatings(input, headRefOid),
      ),
    ],
    ["Author's ratings", judge(pullRequest, checkAuthorRatings)],
    ["Changed files", judge(files, checkFiles)],
    [
      "Deliberate breaks",
      judge(files, (changes) =>
        checkBreaks(changes.files, input.breaksConfirmed),
      ),
    ],
    ["Required checks", judge(checks, checkRequiredChecks)],
    ["Other checks", judge(checks, checkOtherChecks)],
    ["Greptile approval", judgeHead(reviews, checkGreptileApproval)],
    ["Greptile score", judgeHead(edits, checkGreptileScore)],
    ["Review threads", judge(threads, checkThreads)],
    ["Change requests", judge(reviews, checkChangeRequests)],
    ["Main", judge(main, ({ sha, checks }) => checkMain(sha, checks))],
  ];
  return rules.map(([rule, verdict]) => ({ rule, ...verdict }));
};
