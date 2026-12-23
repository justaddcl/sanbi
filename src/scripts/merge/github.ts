import { execFileSync } from "node:child_process";
import { z } from "zod";

import { BASE_BRANCH, REPOSITORY, REPOSITORY_NAME } from "./policy";
import {
  changedFileSchema,
  checkRunSchema,
  type Checks,
  editSchema,
  pullRequestSchema,
  reviewSchema,
  shaSchema,
  statusSchema,
  threadSchema,
  treeSchema,
} from "./schemas";

/** Runs gh with these arguments and returns what it prints. */
export type RunGh = (args: string[], input?: string) => string;

const GH_TIMEOUT_MS = 60_000;
/** Edit history repeats the whole description, so allow for large answers. */
const GH_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Never goes through a shell, so nothing in the arguments is interpreted. */
export const runGh: RunGh = (args, input) =>
  execFileSync("gh", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: GH_TIMEOUT_MS,
    maxBuffer: GH_MAX_OUTPUT_BYTES,
  });

const PAGE_SIZE = 100;
/** A longer list than this is treated as one that may be incomplete. */
const MAX_PAGES = 30;
/** GitHub stops listing a commit's statuses here. */
const MAX_STATUSES = 1000;
/** The list of check runs only covers this many of a commit's newest suites. */
const MAX_CHECK_SUITES = 1000;

const PULL_REQUEST_FIELDS = `state isDraft baseRefName headRefOid
  isCrossRepository headRepository { nameWithOwner } mergeable
  mergeCommit { oid } changedFiles body`;

/** The fields read from each list on a pull request. */
const CONNECTIONS = {
  userContentEdits: "editedAt deletedAt editor { __typename login } diff",
  reviews: "state submittedAt author { __typename login } commit { oid }",
  reviewThreads: "isResolved",
};

const buildPullRequestQuery = (selection: string, paged = false) =>
  `query($owner: String!, $name: String!, $number: Int!${paged ? ", $cursor: String" : ""}) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { ${selection} }
  }
}`;

const answerSchema = <Schema extends z.ZodType>(pullRequest: Schema) =>
  z.object({
    data: z.object({ repository: z.object({ pullRequest }) }),
  });

const connectionSchema = <Node extends z.ZodType>(node: Node) =>
  z.object({
    connection: z.object({
      totalCount: z.number().int(),
      pageInfo: z.object({
        hasNextPage: z.boolean(),
        endCursor: z.string().nullable(),
      }),
      nodes: z.array(node),
    }),
  });

const incomplete = (what: string) =>
  new Error(`the list of ${what} may be incomplete`);

/** The only part of this command that talks to GitHub. */
export const createGitHub = (run: RunGh) => {
  const getJson = (path: string): unknown =>
    JSON.parse(run(["api", `repos/${REPOSITORY_NAME}/${path}`]));

  const query = (text: string, number: number, cursor?: string): unknown =>
    JSON.parse(
      run([
        "api",
        "graphql",
        "-f",
        `query=${text}`,
        "-f",
        `owner=${REPOSITORY.owner}`,
        "-f",
        `name=${REPOSITORY.name}`,
        "-F",
        `number=${number}`,
        ...(cursor ? ["-f", `cursor=${cursor}`] : []),
      ]),
    );

  const readConnection = <Node extends z.ZodType>(
    number: number,
    field: keyof typeof CONNECTIONS,
    node: Node,
  ) => {
    const text = buildPullRequestQuery(
      `connection: ${field}(first: ${PAGE_SIZE}, after: $cursor) {
        totalCount pageInfo { hasNextPage endCursor }
        nodes { ${CONNECTIONS[field]} }
      }`,
      true,
    );
    const schema = answerSchema(connectionSchema(node));
    const nodes: z.infer<Node>[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { connection } = schema.parse(query(text, number, cursor)).data
        .repository.pullRequest;
      nodes.push(...connection.nodes);
      const { hasNextPage, endCursor } = connection.pageInfo;
      if (!hasNextPage) {
        if (nodes.length !== connection.totalCount) {
          throw incomplete(field);
        }
        return nodes;
      }
      if (!endCursor || endCursor === cursor) {
        break;
      }
      cursor = endCursor;
    }
    throw incomplete(field);
  };

  /** Follows a REST list until a page comes back short. */
  const readPages = <Item>(
    path: string,
    readItems: (answer: unknown) => Item[],
  ) => {
    const items: Item[] = [];
    const separator = path.includes("?") ? "&" : "?";
    for (let page = 1; page <= MAX_PAGES; page++) {
      const next = readItems(
        getJson(`${path}${separator}per_page=${PAGE_SIZE}&page=${page}`),
      );
      items.push(...next);
      if (next.length < PAGE_SIZE) {
        return items;
      }
    }
    throw incomplete(path);
  };

  const readCheckRuns = (sha: string) => {
    const suites = z
      .object({ total_count: z.number().int() })
      .parse(getJson(`commits/${sha}/check-suites?per_page=1`)).total_count;
    if (suites >= MAX_CHECK_SUITES) {
      throw incomplete("check runs");
    }
    let total = 0;
    const runs = readPages(`commits/${sha}/check-runs?filter=all`, (answer) => {
      const page = z
        .object({
          total_count: z.number().int(),
          check_runs: z.array(checkRunSchema),
        })
        .parse(answer);
      total = page.total_count;
      return page.check_runs;
    });
    if (runs.length !== total) {
      throw incomplete("check runs");
    }
    return runs;
  };

  const readStatuses = (sha: string) => {
    const statuses = readPages(`commits/${sha}/statuses`, (answer) =>
      z.array(statusSchema).parse(answer),
    );
    if (statuses.length >= MAX_STATUSES) {
      throw incomplete("commit statuses");
    }
    return statuses;
  };

  return {
    readPullRequest: (number: number) =>
      answerSchema(pullRequestSchema).parse(
        query(buildPullRequestQuery(PULL_REQUEST_FIELDS), number),
      ).data.repository.pullRequest,
    readEdits: (number: number) =>
      readConnection(number, "userContentEdits", editSchema),
    readReviews: (number: number) =>
      readConnection(number, "reviews", reviewSchema),
    readThreads: (number: number) =>
      readConnection(number, "reviewThreads", threadSchema),
    readFiles: (number: number) =>
      readPages(`pulls/${number}/files`, (answer) =>
        z.array(changedFileSchema).parse(answer),
      ),
    readMergeBase: (base: string, head: string) =>
      z
        .object({ merge_base_commit: z.object({ sha: shaSchema }) })
        .parse(getJson(`compare/${base}...${head}?per_page=1`))
        .merge_base_commit.sha,
    readTree: (commit: string) => {
      const { truncated, tree } = treeSchema.parse(
        getJson(`git/trees/${commit}?recursive=1`),
      );
      if (truncated) {
        throw incomplete("files in the commit");
      }
      return tree;
    },
    readMainSha: () =>
      z
        .object({ object: z.object({ sha: shaSchema }) })
        .parse(getJson(`git/ref/heads/${BASE_BRANCH}`)).object.sha,
    readChecks: (sha: string): Checks => ({
      runs: readCheckRuns(sha),
      statuses: readStatuses(sha),
    }),
    /** Merges only if the pull request's head is still this commit. */
    squashMerge: (number: number, head: string) => {
      run([
        "pr",
        "merge",
        String(number),
        "--repo",
        REPOSITORY_NAME,
        "--squash",
        "--match-head-commit",
        head,
      ]);
    },
    comment: (number: number, body: string) => {
      run(
        [
          "pr",
          "comment",
          String(number),
          "--repo",
          REPOSITORY_NAME,
          "--body-file",
          "-",
        ],
        body,
      );
    },
  };
};

export type GitHub = ReturnType<typeof createGitHub>;
