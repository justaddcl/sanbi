import { pass, refuse, REQUIRED_CHECKS, type Verdict } from "./policy";
import { type CheckRun, type Checks } from "./schemas";

type Result = {
  name: string;
  outcome: "success" | "skipped" | "pending" | "failed";
  /** What GitHub said, for the reason. */
  detail: string;
};

const keepLatest = <Item extends { id: number }>(
  items: Item[],
  getKey: (item: Item) => string,
) => [
  ...new Map(
    [...items].sort((a, b) => a.id - b.id).map((item) => [getKey(item), item]),
  ).values(),
];

/** GitHub treats status contexts, unlike check run names, as case-insensitive. */
const getStatusName = (context: string) =>
  REQUIRED_CHECKS.find(
    (required) => required.toLowerCase() === context.toLowerCase(),
  ) ?? context;

const getCheckName = ({ app, name }: CheckRun) =>
  JSON.stringify([app?.slug, name]);

/**
 * A retry replaces the earlier run in its suite. The same check in another
 * suite still counts, except one that was cancelled to make way for a newer one.
 */
const keepCurrentRuns = (runs: CheckRun[]) => {
  const current = keepLatest(runs, (run) =>
    JSON.stringify([getCheckName(run), run.check_suite?.id]),
  );
  return current.filter(
    (run) =>
      run.conclusion !== "cancelled" ||
      !current.some(
        (other) =>
          getCheckName(other) === getCheckName(run) && other.id > run.id,
      ),
  );
};

/** Check runs and commit statuses are separate APIs, so read both. */
const getLatestResults = ({ runs, statuses }: Checks): Result[] => [
  ...keepCurrentRuns(runs).map(({ name, status, conclusion }): Result => {
    if (status !== "completed") {
      return { name, outcome: "pending", detail: status };
    }
    return {
      name,
      outcome:
        conclusion === "success" || conclusion === "skipped"
          ? conclusion
          : "failed",
      detail: conclusion ?? "without a conclusion",
    };
  }),
  ...keepLatest(statuses, ({ context }) => context.toLowerCase()).map(
    ({ context, state }): Result => ({
      name: getStatusName(context),
      outcome: state === "success" || state === "pending" ? state : "failed",
      detail: state,
    }),
  ),
];

const isRequired = (name: string) =>
  REQUIRED_CHECKS.some((required) => required === name);

const describe = ({ name, detail }: Result) => `${name} is ${detail}`;

const getRequiredResults = (checks: Checks) => {
  const results = getLatestResults(checks);
  const missing = REQUIRED_CHECKS.filter(
    (required) => !results.some(({ name }) => name === required),
  );
  const unsuccessful = results.filter(
    ({ name, outcome }) => isRequired(name) && outcome !== "success",
  );
  return { missing, unsuccessful };
};

export const checkRequiredChecks = (checks: Checks): Verdict => {
  const { missing, unsuccessful } = getRequiredResults(checks);
  const problems = [
    ...missing.map((name) => `${name} is missing`),
    ...unsuccessful.map(describe),
  ];
  return problems.length > 0
    ? refuse(problems.join("; "))
    : pass(`all ${REQUIRED_CHECKS.length} succeeded on the head commit`);
};

export const checkOtherChecks = (checks: Checks): Verdict => {
  const problems = getLatestResults(checks).filter(
    ({ name, outcome }) =>
      !isRequired(name) && outcome !== "success" && outcome !== "skipped",
  );
  return problems.length > 0
    ? refuse(problems.map(describe).join("; "))
    : pass("none failed or pending");
};

export type MainHealth = {
  state: "healthy" | "waiting" | "broken";
  reason: string;
};

/** Judges the newest commit on main by its required checks alone. */
export const getMainHealth = (sha: string, checks: Checks): MainHealth => {
  const { missing, unsuccessful } = getRequiredResults(checks);
  const problems = [
    ...unsuccessful.map(describe),
    ...missing.map((name) => `${name} has not reported`),
  ];
  if (problems.length === 0) {
    return {
      state: "healthy",
      reason: `every required check passed on ${sha}`,
    };
  }
  return {
    state: unsuccessful.some(({ outcome }) => outcome !== "pending")
      ? "broken"
      : "waiting",
    reason: `on ${sha}, ${problems.join("; ")}`,
  };
};

export const checkMain = (sha: string, checks: Checks): Verdict => {
  const { state, reason } = getMainHealth(sha, checks);
  return state === "healthy"
    ? pass(reason)
    : refuse(`main is ${state}: ${reason}`);
};
