import { z } from "zod";

import { getMainHealth, type MainHealth } from "./checks";
import { type GitHub } from "./github";
import { renderRecord } from "./record";
import {
  type CallerInput,
  checkPullRequestState,
  evaluateRules,
  type Evidence,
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
const gatherEvidence = (github: GitHub, number: number): Evidence => {
  const pullRequest = attempt(() => github.readPullRequest(number));
  return {
    pullRequest,
    files: attempt(() => {
      const { baseRefOid, headRefOid, changedFiles } = need(pullRequest);
      return {
        files: github.readFiles(number),
        changedFiles,
        baseTree: github.readTree(github.readMergeBase(baseRefOid, headRefOid)),
        headTree: github.readTree(headRefOid),
      };
    }),
    checks: attempt(() => github.readChecks(need(pullRequest).headRefOid)),
    reviews: attempt(() => github.readReviews(number)),
    edits: attempt(() => github.readEdits(number)),
    threads: attempt(() => github.readThreads(number)),
    main: attempt(() => readMain(github)),
  };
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
  const state = checkPullRequestState(pullRequest);
  return state.passed ? undefined : state.reason;
};

export type MergeOptions = CallerInput & { number: number; dryRun: boolean };

/** Merges the pull request only if every rule holds. Returns the exit code. */
export const mergePullRequest = (
  github: GitHub,
  options: MergeOptions,
  log: Log,
): number => {
  const { number, dryRun, breaksConfirmed } = options;
  const evidence = gatherEvidence(github, number);
  const results = evaluateRules(evidence, options);
  for (const { rule, passed, reason } of results) {
    log(`${passed ? "PASS  " : "REFUSE"}  ${rule}: ${reason}`);
  }

  const refused = results.filter(({ passed }) => !passed).length;
  const { pullRequest, main } = evidence;
  if (refused > 0 || !pullRequest.ok || !main.ok) {
    log(
      `Not merged: ${refused} of ${results.length} rules do not hold for #${number}.`,
    );
    return MERGE_EXIT_CODES.notMerged;
  }
  const head = pullRequest.value.headRefOid;
  if (dryRun) {
    log(
      `Dry run: every rule holds, so #${number} would be squash merged at ${head}. Nothing was merged.`,
    );
    return MERGE_EXIT_CODES.merged;
  }

  const change = findLastMinuteChange(github, number, head, main.value.sha);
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
    results,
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
  const main = attempt(() => readMain(github));
  if (!main.ok) {
    log(`main could not be read: ${main.error}`);
    return MAIN_EXIT_CODES.unread;
  }
  const { state, reason } = getMainHealth(main.value.sha, main.value.checks);
  log(`main is ${state}: ${reason}`);
  return MAIN_EXIT_CODES[state];
};
