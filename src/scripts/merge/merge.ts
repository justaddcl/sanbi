import { z } from "zod";

import { getMainHealth, type MainHealth } from "./checks";
import { readCheckout, type RunGit } from "./git";
import { type GitHub } from "./github";
import { quoteBreaks, renderRecord } from "./record";
import {
  type CallerInput,
  checkAuthorRatings,
  checkPullRequestState,
  evaluateRules,
  type Evidence,
  type RuleResult,
  type Source,
} from "./rules";

export const MERGE_EXIT_CODES = {
  merged: 0,
  notMerged: 1,
  mergedWithoutRecord: 4,
} as const;

export const MAIN_EXIT_CODES: Record<MainHealth["state"] | "unread", number> = {
  healthy: 0,
  broken: 1,
  waiting: 2,
  unread: 3,
};

type Log = (line: string) => void;

const describeError = (error: unknown) => {
  if (error instanceof z.ZodError) {
    const path = error.issues[0]?.path.join(".") ?? "";
    return `unexpected data at ${path === "" ? "the top level" : path}`;
  }
  const { stderr } = error as { stderr?: unknown };
  const text =
    typeof stderr === "string" && stderr.trim()
      ? stderr
      : error instanceof Error
        ? error.message
        : String(error);
  const lines = text.trim().split("\n");
  return lines.find((line) => !line.startsWith("hint:")) ?? lines[0]!;
};

const attempt = <Value>(read: () => Value): Source<Value> => {
  try {
    return { ok: true, value: read() };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
};

const need = <Value>(source: Source<Value>) => {
  if (!source.ok) {
    throw new Error(source.error);
  }
  return source.value;
};

const readMain = (github: GitHub) => {
  const sha = github.readMainSha();
  return { sha, checks: github.readChecks(sha) };
};

/** Fetches everything the rules need. One failed read does not stop the rest. */
const gatherEvidence = (
  github: GitHub,
  git: RunGit,
  number: number,
): Evidence => {
  const pullRequest = attempt(() => github.readPullRequest(number));
  const main = attempt(() => readMain(github));
  return {
    checkout: attempt(() => readCheckout(git)),
    pullRequest,
    main,
    files: attempt(() => {
      const { headRefOid, changedFiles } = need(pullRequest);
      const { sha } = need(main);
      return {
        files: github.readFiles(number),
        changedFiles,
        baseTree: github.readTree(github.readMergeBase(sha, headRefOid)),
        headTree: github.readTree(headRefOid),
        mainTree: github.readTree(sha),
      };
    }),
    checks: attempt(() => github.readChecks(need(pullRequest).headRefOid)),
    reviews: attempt(() => github.readReviews(number)),
    edits: attempt(() => github.readEdits(number)),
    threads: attempt(() => github.readThreads(number)),
  };
};

const judgeAll = (github: GitHub, git: RunGit, options: MergeOptions) => {
  const evidence = gatherEvidence(github, git, options.number);
  return { evidence, results: evaluateRules(evidence, options) };
};

const formatResult = ({ passed, rule, reason }: RuleResult) =>
  `${passed ? "PASS  " : "REFUSE"}  ${rule}: ${reason}`;

/** What differs when every rule is judged a second time, if anything does. */
const findChange = (
  head: string,
  mainSha: string,
  { evidence, results }: ReturnType<typeof judgeAll>,
) => {
  const { pullRequest, main } = evidence;
  if (pullRequest.ok && pullRequest.value.headRefOid !== head) {
    return `the head commit changed from ${head} to ${pullRequest.value.headRefOid}`;
  }
  if (main.ok && main.value.sha !== mainSha) {
    return `main moved from ${mainSha} to ${main.value.sha}`;
  }
  const refused = results.filter(({ passed }) => !passed);
  return refused.length > 0
    ? `\n${refused.map(formatResult).join("\n")}\nThese changed while being checked`
    : undefined;
};

/** Looks again at what could have moved while the rules were being checked. */
const findLastMinuteChange = (
  github: GitHub,
  number: number,
  head: string,
  mainSha: string,
) => {
  const latest = attempt(() => ({
    pullRequest: github.readPullRequest(number),
    mainSha: github.readMainSha(),
  }));
  if (!latest.ok) {
    return `it could not be read again: ${latest.error}`;
  }
  const { pullRequest } = latest.value;
  if (pullRequest.headRefOid !== head) {
    return `the head commit changed from ${head} to ${pullRequest.headRefOid}`;
  }
  if (latest.value.mainSha !== mainSha) {
    return `main moved from ${mainSha} to ${latest.value.mainSha}`;
  }
  return [
    checkPullRequestState(pullRequest),
    checkAuthorRatings(pullRequest),
  ].find(({ passed }) => !passed)?.reason;
};

export type MergeOptions = CallerInput & { number: number; dryRun: boolean };

/** Merges the pull request only if every rule holds. Returns the exit code. */
export const mergePullRequest = (
  github: GitHub,
  git: RunGit,
  options: MergeOptions,
  log: Log,
): number => {
  const { number, dryRun, breaksConfirmed } = options;
  const first = judgeAll(github, git, options);
  for (const result of first.results) {
    log(formatResult(result));
  }

  const refused = first.results.filter(({ passed }) => !passed).length;
  const { pullRequest, main } = first.evidence;
  if (refused > 0 || !pullRequest.ok || !main.ok) {
    log(
      `Not merged: ${refused} of ${first.results.length} rules do not hold for #${number}.`,
    );
    return MERGE_EXIT_CODES.notMerged;
  }
  const head = pullRequest.value.headRefOid;
  if (dryRun) {
    if (breaksConfirmed?.trim()) {
      log(
        `A merge would publish this on the pull request:\n${quoteBreaks(breaksConfirmed)}`,
      );
    }
    log(
      `Dry run: every rule holds, so #${number} would be squash merged at ${head}. Nothing was merged.`,
    );
    return MERGE_EXIT_CODES.merged;
  }

  // Reading takes a while, and threads, reviews, checks and ratings can all
  // change without a new commit. Judge everything again before merging.
  const second = judgeAll(github, git, options);
  const change =
    findChange(head, main.value.sha, second) ??
    findLastMinuteChange(github, number, head, main.value.sha);
  if (change) {
    log(`Not merged: ${change}. Run the command again.`);
    return MERGE_EXIT_CODES.notMerged;
  }

  const merge = attempt(() => github.squashMerge(number, head));
  const after = attempt(() => github.readPullRequest(number));
  const failure = merge.ok ? "" : ` gh reported: ${merge.error}`;
  if (!after.ok) {
    log(
      `Could not confirm whether #${number} merged: ${after.error}.${failure} Look at it on GitHub before doing anything else.`,
    );
    return MERGE_EXIT_CODES.notMerged;
  }
  const { state, mergeCommit, headRefOid } = after.value;
  if (state !== "MERGED" || !mergeCommit || headRefOid !== head) {
    log(`Not merged: GitHub says #${number} is ${state}.${failure}`);
    return MERGE_EXIT_CODES.notMerged;
  }
  log(`Merged #${number} at ${head} as ${mergeCommit.oid}.${failure}`);
  log("Now watch the checks on main with: pnpm merge:sanbi --check-main");

  const record = renderRecord({
    head,
    mergeCommit: mergeCommit.oid,
    results: second.results,
    breaksConfirmed,
  });
  const comment = attempt(() => github.comment(number, record));
  if (!comment.ok) {
    log(
      `The merge is done, but its record was not posted: ${comment.error}. Post this on #${number} by hand:\n\n${record}`,
    );
    return MERGE_EXIT_CODES.mergedWithoutRecord;
  }
  return MERGE_EXIT_CODES.merged;
};

export const reportMainHealth = (github: GitHub, log: Log): number => {
  const main = attempt(() => ({
    ...readMain(github),
    latestSha: github.readMainSha(),
  }));
  if (!main.ok) {
    log(`main could not be read: ${main.error}`);
    return MAIN_EXIT_CODES.unread;
  }
  const { sha, checks, latestSha } = main.value;
  if (latestSha !== sha) {
    log(`main is waiting: it moved from ${sha} to ${latestSha}`);
    return MAIN_EXIT_CODES.waiting;
  }
  const { state, reason } = getMainHealth(sha, checks);
  log(`main is ${state}: ${reason}`);
  return MAIN_EXIT_CODES[state];
};
