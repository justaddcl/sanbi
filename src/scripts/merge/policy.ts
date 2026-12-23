/** The only repository this command reads from or merges into. */
export const REPOSITORY = { owner: "justaddcl", name: "sanbi" } as const;
export const REPOSITORY_NAME = `${REPOSITORY.owner}/${REPOSITORY.name}`;
export const BASE_BRANCH = "main";

export const REQUIRED_CHECKS = [
  "ci/circleci: lint",
  "ci/circleci: unit_test",
  "ci/circleci: e2e_test",
  "ci/circleci: verify_journeys",
  "Vercel",
] as const;

export const GREPTILE_LOGIN = "greptile-apps";
export const GREPTILE_PASSING_SCORE = 5;

export type Verdict = { passed: boolean; reason: string };

export const pass = (reason: string): Verdict => ({ passed: true, reason });

export const refuse = (reason: string): Verdict => ({ passed: false, reason });
