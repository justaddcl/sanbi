/** @jest-environment node */
import { createSha } from "@testUtils/generators/createSha";
import {
  createCheckRun,
  createPassingChecks,
  createStatus,
} from "@testUtils/models/merge/fixtures";

import {
  checkOtherChecks,
  checkRequiredChecks,
  getMainHealth,
} from "../checks";
import { REQUIRED_CHECKS } from "../policy";
import { type CheckRun, type Checks } from "../schemas";

const [required] = REQUIRED_CHECKS;

/** Passing checks, with one required status replaced. */
const replaceRequired = (
  ...replacements: ReturnType<typeof createStatus>[]
): Checks => {
  const { runs, statuses } = createPassingChecks();
  return {
    runs,
    statuses: [
      ...statuses.filter(({ context }) => context !== required),
      ...replacements,
    ],
  };
};

describe("required checks", () => {
  it("passes when all have succeeded", () => {
    expect(checkRequiredChecks(createPassingChecks()).passed).toBe(true);
  });

  it.each(REQUIRED_CHECKS)("refuses when %s is missing", (name) => {
    const checks = createPassingChecks();
    checks.statuses = checks.statuses.filter(({ context }) => context !== name);

    expect(checkRequiredChecks(checks).reason).toContain(`${name} is missing`);
  });

  it.each(["pending", "failure", "error"] as const)(
    "refuses a %s status",
    (state) => {
      const checks = replaceRequired(
        createStatus({ context: required, state }),
      );

      expect(checkRequiredChecks(checks).reason).toContain(
        `${required} is ${state}`,
      );
    },
  );

  it.each(["skipped", "neutral", "cancelled"] as const)(
    "refuses a %s check run",
    (conclusion) => {
      const checks = replaceRequired();
      checks.runs.push(createCheckRun({ name: required, conclusion }));

      expect(checkRequiredChecks(checks).passed).toBe(false);
    },
  );

  it("uses the latest result for a name", () => {
    const older = createStatus({ context: required, id: 1, state: "success" });
    const newer = createStatus({ context: required, id: 2, state: "failure" });

    expect(checkRequiredChecks(replaceRequired(newer, older)).passed).toBe(
      false,
    );
    expect(
      checkRequiredChecks(
        replaceRequired(
          { ...older, state: "failure" },
          { ...newer, state: "success" },
        ),
      ).passed,
    ).toBe(true);
  });

  it("treats a status that differs only in case as the same check", () => {
    const checks = createPassingChecks();
    checks.statuses.push(
      createStatus({
        context: required.toUpperCase(),
        state: "failure",
        id: Number.MAX_SAFE_INTEGER,
      }),
    );

    expect(checkRequiredChecks(checks).reason).toContain(
      `${required} is failure`,
    );
    expect(getMainHealth(createSha(), checks).state).toBe("broken");
  });

  it("lets a later status replace one that differs only in case", () => {
    const checks = replaceRequired(
      createStatus({
        context: required.toUpperCase(),
        state: "failure",
        id: 1,
      }),
      createStatus({ context: required, state: "success", id: 2 }),
    );

    expect(checkRequiredChecks(checks).passed).toBe(true);
  });

  it("refuses when a status succeeds and a check run of its name fails", () => {
    const checks = createPassingChecks();
    checks.runs.push(createCheckRun({ name: required, conclusion: "failure" }));

    expect(checkRequiredChecks(checks).passed).toBe(false);
  });
});

describe("other checks", () => {
  it("passes when others succeed or are skipped", () => {
    const checks = createPassingChecks();
    checks.runs.push(createCheckRun({ conclusion: "skipped" }));

    expect(checkOtherChecks(checks).passed).toBe(true);
  });

  it.each([
    createCheckRun({ conclusion: "failure" }),
    createCheckRun({ conclusion: "cancelled" }),
    createCheckRun({ conclusion: "neutral" }),
    createCheckRun({ status: "in_progress", conclusion: null }),
    createCheckRun({ conclusion: null }),
  ])("refuses the check run $name ($status, $conclusion)", (run) => {
    const checks = createPassingChecks();
    checks.runs.push(run);

    expect(checkOtherChecks(checks).reason).toContain(run.name);
  });

  it.each(["pending", "failure"] as const)("refuses a %s status", (state) => {
    const checks = createPassingChecks();
    const status = createStatus({ state });
    checks.statuses.push(status);

    expect(checkOtherChecks(checks).reason).toContain(status.context);
  });

  describe("when one check ran twice on the commit", () => {
    const older = createCheckRun({ id: 1, check_suite: { id: 1 } });
    const newer = { ...older, id: 2, check_suite: { id: 2 } };
    const judge = (...runs: CheckRun[]) =>
      checkOtherChecks({ ...createPassingChecks(), runs }).passed;

    it("lets a retry replace the earlier run in its suite", () => {
      const retry = { ...newer, check_suite: older.check_suite };

      expect(judge({ ...older, conclusion: "failure" }, retry)).toBe(true);
      expect(judge(older, { ...retry, conclusion: "failure" })).toBe(false);
    });

    it.each([
      { status: "in_progress", conclusion: null },
      { status: "completed", conclusion: "failure" },
    ] as const)(
      "still counts an older run in another suite ($status, $conclusion)",
      (result) => {
        expect(judge({ ...older, ...result }, newer)).toBe(false);
      },
    );

    it("ignores a cancelled run only when a newer one replaced it", () => {
      expect(judge({ ...older, conclusion: "cancelled" }, newer)).toBe(true);
      expect(judge(older, { ...newer, conclusion: "cancelled" })).toBe(false);
    });
  });
});

describe("main health", () => {
  const sha = createSha();

  it("is healthy when every required check passed", () => {
    expect(getMainHealth(sha, createPassingChecks()).state).toBe("healthy");
  });

  it("ignores checks that are not required", () => {
    const checks = createPassingChecks();
    checks.runs.push(createCheckRun({ conclusion: "failure" }));

    expect(getMainHealth(sha, checks).state).toBe("healthy");
  });

  it.each([
    ["waiting", replaceRequired()],
    [
      "waiting",
      replaceRequired(createStatus({ context: required, state: "pending" })),
    ],
    [
      "broken",
      replaceRequired(createStatus({ context: required, state: "failure" })),
    ],
  ])("is %s", (state, checks) => {
    const health = getMainHealth(sha, checks);

    expect(health.state).toBe(state);
    expect(health.reason).toContain(required);
  });
});
