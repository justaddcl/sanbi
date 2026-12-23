import { faker } from "@faker-js/faker";
import { createSha } from "@testUtils/generators/createSha";

import {
  GREPTILE_LOGIN,
  REPOSITORY_NAME,
  REQUIRED_CHECKS,
} from "@/scripts/merge/policy";
import {
  type ChangedFile,
  type CheckRun,
  type Checks,
  type CommitStatus,
  type Edit,
  type PullRequest,
  type Review,
  type TreeEntry,
} from "@/scripts/merge/schemas";

export const createNumber = () => faker.number.int({ min: 1, max: 100_000 });

const createTimestamp = (minute: number) =>
  new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

export const createRatingBlock = (risk = "Low", blastRadius = "Low") =>
  `**Risk:** ${risk} · **Blast radius:** ${blastRadius}, ${faker.lorem.words(3)}`;

export const createPullRequest = (
  overrides: Partial<PullRequest> = {},
): PullRequest => ({
  state: "OPEN",
  isDraft: false,
  baseRefName: "main",
  headRefOid: createSha(),
  isCrossRepository: false,
  headRepository: { nameWithOwner: REPOSITORY_NAME },
  mergeable: "MERGEABLE",
  mergeCommit: null,
  changedFiles: 1,
  body: `${createRatingBlock()}\n\n${faker.lorem.paragraph()}`,
  ...overrides,
});

export const greptile = { __typename: "Bot", login: GREPTILE_LOGIN };

export const createPerson = () => ({
  __typename: "User",
  login: faker.internet.username(),
});

export const createGreptileSection = (reviewed: string, score = 5) =>
  [
    "<!-- greptile_comment -->",
    faker.lorem.sentence(),
    `<!-- greptile_confidence_score:${score} -->`,
    `<sub>Reviews (1) · Last reviewed commit: ["${faker.git.commitMessage()}"](https://github.com/${REPOSITORY_NAME}/commit/${reviewed})</sub>`,
    "<!-- /greptile_comment -->",
  ].join("\n\n");

export const createEdit = (
  minute: number,
  text: string,
  overrides: Partial<Edit> = {},
): Edit => ({
  editedAt: createTimestamp(minute),
  deletedAt: null,
  editor: greptile,
  diff: text,
  ...overrides,
});

export const createReview = (
  minute: number,
  head: string,
  overrides: Partial<Review> = {},
): Review => ({
  state: "APPROVED",
  submittedAt: createTimestamp(minute),
  author: greptile,
  commit: { oid: head },
  ...overrides,
});

export const createCheckRun = (
  overrides: Partial<CheckRun> = {},
): CheckRun => ({
  id: createNumber(),
  name: faker.lorem.words(2),
  status: "completed",
  conclusion: "success",
  app: { slug: faker.lorem.slug() },
  check_suite: { id: createNumber() },
  ...overrides,
});

export const createStatus = (
  overrides: Partial<CommitStatus> = {},
): CommitStatus => ({
  id: createNumber(),
  context: faker.lorem.words(2),
  state: "success",
  ...overrides,
});

export const createPassingChecks = (): Checks => ({
  runs: [createCheckRun()],
  statuses: REQUIRED_CHECKS.map((context) => createStatus({ context })),
});

export const createTreeEntry = (
  path: string,
  overrides: Partial<TreeEntry> = {},
): TreeEntry => ({
  path,
  mode: "100644",
  type: "blob",
  sha: createSha(),
  ...overrides,
});

export const createDocPath = () =>
  `docs/${faker.string.uuid()}/${faker.lorem.slug()}.md`;

export const createTestPath = () =>
  `src/lib/__tests__/${faker.string.uuid()}.test.ts`;

/** A change to these files, with trees that agree with the list. */
export const createFileChanges = (
  paths: string[] = [createDocPath()],
  status: ChangedFile["status"] = "modified",
) => {
  const unchanged = createTreeEntry(faker.system.filePath().slice(1));
  const baseTree =
    status === "added"
      ? [unchanged]
      : [unchanged, ...paths.map((path) => createTreeEntry(path))];
  return {
    files: paths.map((filename): ChangedFile => ({ filename, status })),
    changedFiles: paths.length,
    baseTree,
    headTree: [unchanged, ...paths.map((path) => createTreeEntry(path))],
    mainTree: [...baseTree],
  };
};
