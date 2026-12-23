import { createSha } from "@testUtils/generators/createSha";

import { type RunGit } from "@/scripts/merge/git";
import { type RunGh } from "@/scripts/merge/github";
import { REPOSITORY_NAME } from "@/scripts/merge/policy";

import {
  createEdit,
  createFileChanges,
  createGreptileSection,
  createNumber,
  createPassingChecks,
  createPullRequest,
  createReview,
} from "./fixtures";

/** What GitHub holds about a pull request that every rule passes. */
export const createScenario = () => {
  const pullRequest = createPullRequest();
  const head = pullRequest.headRefOid;
  const changes = createFileChanges();
  const mainSha = createSha();
  return {
    number: createNumber(),
    pullRequest,
    ...changes,
    mergeBase: createSha(),
    mainSha,
    /** What git says about the checkout that the command runs from. */
    checkoutHead: mainSha,
    checkoutStatus: "",
    mergeCommit: createSha(),
    checkSuites: 1,
    headChecks: createPassingChecks(),
    mainChecks: createPassingChecks(),
    reviews: [createReview(2, head)],
    edits: [createEdit(1, createGreptileSection(head))],
    threads: [{ isResolved: true }],
    /** How many items GitHub returns in one GraphQL page. */
    graphqlPageSize: 100,
  };
};

export type Scenario = ReturnType<typeof createScenario>;

const slicePage = <Item>(items: Item[], path: string) => {
  const url = new URL(path, "https://api.github.com/");
  const size = Number(url.searchParams.get("per_page"));
  const page = Number(url.searchParams.get("page"));
  return items.slice((page - 1) * size, page * size);
};

const answerRest = (scenario: Scenario, path: string): unknown => {
  const { pullRequest, mergeBase, mainSha, number } = scenario;
  const route = path.replace(`repos/${REPOSITORY_NAME}/`, "");
  const tree = (entries: Scenario["headTree"]) => ({
    truncated: false,
    tree: entries,
  });
  const checks = (sha: string) =>
    sha === mainSha ? scenario.mainChecks : scenario.headChecks;

  if (route.startsWith(`pulls/${number}/files`)) {
    return slicePage(scenario.files, route);
  }
  if (route.startsWith(`compare/`)) {
    return { merge_base_commit: { sha: mergeBase } };
  }
  if (route === `git/trees/${mergeBase}?recursive=1`) {
    return tree(scenario.baseTree);
  }
  if (route === `git/trees/${pullRequest.headRefOid}?recursive=1`) {
    return tree(scenario.headTree);
  }
  if (route === `git/trees/${mainSha}?recursive=1`) {
    return tree(scenario.mainTree);
  }
  if (route === "git/ref/heads/main") {
    return { object: { sha: mainSha } };
  }
  if (/^commits\/\w+\/check-suites\?/.test(route)) {
    return { total_count: scenario.checkSuites };
  }
  const [, sha, kind] =
    /^commits\/(\w+)\/(check-runs|statuses)\?/.exec(route) ?? [];
  if (sha && kind === "check-runs") {
    const { runs } = checks(sha);
    return { total_count: runs.length, check_runs: slicePage(runs, route) };
  }
  if (sha && kind === "statuses") {
    return slicePage(checks(sha).statuses, route);
  }
  throw new Error(`Unexpected path: ${path}`);
};

const answerQuery = (scenario: Scenario, args: string[]) => {
  const read = (name: string) =>
    args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
  const connections = {
    userContentEdits: scenario.edits,
    reviews: scenario.reviews,
    reviewThreads: scenario.threads,
  };
  const field = /connection: (\w+)\(/.exec(read("query") ?? "")?.[1] as
    | keyof typeof connections
    | undefined;
  let pullRequest: unknown = scenario.pullRequest;
  if (field) {
    const items: unknown[] = connections[field];
    const start = Number(read("cursor") ?? 0);
    const end = start + scenario.graphqlPageSize;
    pullRequest = {
      connection: {
        totalCount: items.length,
        pageInfo: {
          hasNextPage: end < items.length,
          endCursor: String(end),
        },
        nodes: items.slice(start, end),
      },
    };
  }
  return { data: { repository: { pullRequest } } };
};

/** Stands in for git in the checkout that the command runs from. */
export const createFakeGit = (scenario: Scenario) =>
  jest.fn<ReturnType<RunGit>, Parameters<RunGit>>(([command]) => {
    if (command === "rev-parse") {
      return `${scenario.checkoutHead}\n`;
    }
    if (command === "status") {
      return scenario.checkoutStatus;
    }
    throw new Error(`Unexpected git ${command}`);
  });

/** Stands in for gh. Merging changes what later reads say, as GitHub does. */
export const createFakeGh = (scenario: Scenario = createScenario()) => {
  const run = jest.fn<ReturnType<RunGh>, Parameters<RunGh>>((args) => {
    const [command, action] = args;
    if (command === "api" && action === "graphql") {
      return JSON.stringify(answerQuery(scenario, args));
    }
    if (command === "api" && action) {
      return JSON.stringify(answerRest(scenario, action));
    }
    if (command === "pr" && action === "merge") {
      scenario.pullRequest = {
        ...scenario.pullRequest,
        state: "MERGED",
        mergeCommit: { oid: scenario.mergeCommit },
      };
      return "";
    }
    if (command === "pr" && action === "comment") {
      return "";
    }
    throw new Error(`Unexpected gh ${args.join(" ")}`);
  });
  /** The calls that change something on GitHub. */
  const getWrites = () => run.mock.calls.filter(([args]) => args[0] === "pr");
  return { scenario, run, getWrites };
};
