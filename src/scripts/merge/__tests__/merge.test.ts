/** @jest-environment node */
import { createSha } from "@testUtils/generators/createSha";
import {
  createFakeGh,
  createFakeGit,
  type Scenario,
} from "@testUtils/models/merge/fakeGh";
import {
  createCheckRun,
  createDocPath,
  createEdit,
  createFileChanges,
  createGreptileSection,
  createPerson,
  createRatingBlock,
  createReview,
  createStatus,
  createTestPath,
} from "@testUtils/models/merge/fixtures";

import { createGitHub, type RunGh } from "../github";
import {
  type MergeOptions,
  mergePullRequest,
  reportMainHealth,
} from "../merge";
import { REQUIRED_CHECKS } from "../policy";

const PAGE_SIZE = 100;

const setUp = (change: (scenario: Scenario) => void = () => undefined) => {
  const gh = createFakeGh();
  change(gh.scenario);
  const git = createFakeGit(gh.scenario);
  const lines: string[] = [];
  const log = (line: string) => {
    lines.push(line);
  };
  const merge = (options: Partial<MergeOptions> = {}, run: RunGh = gh.run) =>
    mergePullRequest(
      createGitHub(run),
      git,
      {
        number: gh.scenario.number,
        dryRun: false,
        reviewed: gh.scenario.pullRequest.headRefOid,
        risk: "low",
        blastRadius: "low",
        ...options,
      },
      log,
    );
  const output = () => lines.join("\n");
  const refusals = () => lines.filter((line) => line.startsWith("REFUSE"));
  return { ...gh, git, merge, log, output, refusals };
};

/** A gh that answers differently for the calls that `replace` picks out. */
const intercept =
  (run: RunGh, replace: (args: string[]) => string | undefined): RunGh =>
  (args, input) =>
    replace(args) ?? run(args, input);

const fail = (message: string): never => {
  throw Object.assign(new Error("Command failed"), { stderr: message });
};

describe("merging", () => {
  it("squash merges the checked commit and records why", () => {
    const { scenario, merge, getWrites, output } = setUp();
    const { number, mergeCommit } = scenario;
    const head = scenario.pullRequest.headRefOid;

    expect(merge()).toBe(0);

    expect(getWrites()).toEqual([
      [
        [
          "pr",
          "merge",
          String(number),
          "--repo",
          "justaddcl/sanbi",
          "--squash",
          "--match-head-commit",
          head,
        ],
        undefined,
      ],
      [
        [
          "pr",
          "comment",
          String(number),
          "--repo",
          "justaddcl/sanbi",
          "--body-file",
          "-",
        ],
        expect.stringContaining(head),
      ],
    ]);
    const [, record] = getWrites()[1]!;
    expect(record).toContain(mergeCommit);
    expect(record).toContain("risk low and blast radius low");
    expect(output()).toContain(`as ${mergeCommit}`);
    for (const name of [
      "Command checkout",
      "Pull request",
      "Your ratings",
      "Author's ratings",
      "Changed files",
      "Deliberate breaks",
      "Required checks",
      "Other checks",
      "Greptile approval",
      "Greptile score",
      "Review threads",
      "Change requests",
      "Main",
    ]) {
      expect(output()).toContain(`PASS    ${name}: `);
      expect(record).toContain(`**${name}.**`);
    }
  });

  it("asks GraphQL with exactly these arguments", () => {
    const { scenario, merge, run } = setUp();

    merge({ dryRun: true });

    const queries = run.mock.calls.filter(([args]) => args[1] === "graphql");
    expect(queries[0]![0]).toEqual([
      "api",
      "graphql",
      "-f",
      expect.stringMatching(/^query=query\(\$owner: String!/),
      "-f",
      "owner=justaddcl",
      "-f",
      "name=sanbi",
      "-F",
      `number=${scenario.number}`,
    ]);
  });

  it("records the breaks text without private details or mentions", () => {
    const { merge, getWrites, output } = setUp((scenario) => {
      Object.assign(scenario, createFileChanges([createTestPath()]));
    });
    const address = "someone@example.com";
    const breaks = `removed the guard in @clerk/nextjs, reported FAILED \`x\` ${address} /Users/someone/code`;

    expect(merge({ breaksConfirmed: breaks })).toBe(0);

    const [, record] = getWrites()[1]!;
    expect(record).toContain(
      "```text\nremoved the guard in @clerk/nextjs, reported FAILED 'x' [redacted] [redacted]/code\n```",
    );
    expect(record).not.toContain(address);
    expect(record!.split("@clerk")).toHaveLength(2);
    expect(output()).toContain("cannot check");
  });

  it("shows on a dry run the text that a merge would publish", () => {
    const { merge, output } = setUp((scenario) => {
      Object.assign(scenario, createFileChanges([createTestPath()]));
    });
    const address = "someone@example.com";

    merge({ dryRun: true, breaksConfirmed: `${address} reported FAILED` });

    expect(output()).toContain("```text\n[redacted] reported FAILED\n```");
  });

  it.each([
    [true, "a dry run"],
    [false, "a merge"],
  ])("refuses a credential in the breaks text, dry run %s (%s)", (dryRun) => {
    const { merge, output, getWrites } = setUp();
    const token = `ghp_${createSha()}`;

    expect(merge({ dryRun, breaksConfirmed: `${token} reported FAILED` })).toBe(
      1,
    );

    expect(output()).toContain("shaped like a credential");
    expect(output()).not.toContain(token);
    expect(getWrites()).toEqual([]);
  });

  it("changes nothing on a dry run", () => {
    const { scenario, merge, getWrites, output } = setUp();

    expect(merge({ dryRun: true })).toBe(0);

    expect(getWrites()).toEqual([]);
    expect(output()).toContain(
      `would be squash merged at ${scenario.pullRequest.headRefOid}`,
    );
  });

  it("prints every rule that does not hold, and merges nothing", () => {
    const { merge, getWrites, refusals } = setUp((scenario) => {
      scenario.pullRequest.isDraft = true;
      scenario.threads = [{ isResolved: false }];
      scenario.reviews = [];
    });

    expect(merge({ risk: "medium" })).toBe(1);

    expect(refusals()).toHaveLength(4);
    expect(getWrites()).toEqual([]);
  });

  // The first read is judged and printed, the second is judged again, and the
  // third happens just before the merge.
  describe.each([
    ["the second judging", 2],
    ["the last look", 3],
  ])("a change seen at %s", (_name, changedRead) => {
    it.each([
      ["the head commit changed", { headRefOid: createSha() }],
      ["it became a draft", { isDraft: true }],
      ["it was retargeted", { baseRefName: "release" }],
      ["it was closed", { state: "CLOSED" }],
      ["the author raised a rating", { body: createRatingBlock("High") }],
    ] as const)("stops the merge when %s", (_change, change) => {
      const { scenario, merge, run, getWrites } = setUp();
      let reads = 0;
      const replaced = intercept(run, (args) => {
        const isPullRequest = args.some((arg) => arg.includes("mergeCommit"));
        if (!isPullRequest || ++reads !== changedRead) {
          return undefined;
        }
        return JSON.stringify({
          data: {
            repository: {
              pullRequest: { ...scenario.pullRequest, ...change },
            },
          },
        });
      });

      expect(merge({}, replaced)).toBe(1);
      expect(reads).toBeGreaterThanOrEqual(changedRead);
      expect(getWrites()).toEqual([]);
    });
  });

  it.each([
    [
      "a thread is opened",
      (scenario: Scenario) => scenario.threads.push({ isResolved: false }),
    ],
    [
      "a check restarts",
      (scenario: Scenario) =>
        scenario.headChecks.runs.push(
          createCheckRun({ status: "in_progress", conclusion: null }),
        ),
    ],
    [
      "changes are requested",
      (scenario: Scenario) =>
        scenario.reviews.push(
          createReview(3, scenario.pullRequest.headRefOid, {
            author: createPerson(),
            state: "CHANGES_REQUESTED",
          }),
        ),
    ],
  ])("stops when %s without a new commit", (_name, change) => {
    const { scenario, merge, run, getWrites, output } = setUp();
    let reads = 0;
    const replaced: RunGh = (args, input) => {
      if (args.some((arg) => arg.includes("mergeCommit")) && ++reads === 2) {
        change(scenario);
      }
      return run(args, input);
    };

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("changed while being checked");
    expect(getWrites()).toEqual([]);
  });

  it("stops when main moves before the merge", () => {
    const { merge, run, getWrites, output } = setUp();
    const moved = createSha();
    let reads = 0;
    const replaced = intercept(run, (args) =>
      args[1]?.endsWith("git/ref/heads/main") && ++reads > 1
        ? JSON.stringify({ object: { sha: moved } })
        : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain(`to ${moved}`);
    expect(getWrites()).toEqual([]);
  });

  it("says so when GitHub refuses the merge", () => {
    const { merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args[1] === "merge" ? fail("Head branch was modified") : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("Head branch was modified");
    expect(run).not.toHaveBeenCalledWith(
      expect.arrayContaining(["comment"]),
      expect.anything(),
    );
  });

  it("does not claim a merge that GitHub does not report", () => {
    const { merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args[1] === "merge" ? "" : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("Not merged: GitHub says");
  });

  it("confirms a merge even when gh reports an error", () => {
    const { merge, run, getWrites } = setUp();
    const replaced: RunGh = (args, input) => {
      const output = run(args, input);
      return args[1] === "merge" ? fail("connection reset") : output;
    };

    expect(merge({}, replaced)).toBe(0);
    expect(getWrites()).toHaveLength(2);
  });

  it("uses its own exit code when the record is not posted", () => {
    const { scenario, merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args[1] === "comment" ? fail("HTTP 502") : undefined,
    );

    expect(merge({}, replaced)).toBe(4);
    expect(output()).toContain(scenario.mergeCommit);
    expect(output()).toContain("by hand");
  });
});

describe("the checkout the command runs from", () => {
  it("asks git with exactly these arguments, before and again", () => {
    const { merge, git } = setUp();
    const calls = [
      [["rev-parse", "HEAD"]],
      [
        [
          "status",
          "--porcelain",
          "--untracked-files=all",
          "--",
          ":(top)src/scripts/",
          ":(top)package.json",
          ":(top)pnpm-lock.yaml",
        ],
      ],
    ];

    expect(merge()).toBe(0);

    expect(git.mock.calls).toEqual([...calls, ...calls]);
  });

  it("refuses another branch on a dry run and still judges the rest", () => {
    const head = createSha();
    const { scenario, merge, refusals, output, getWrites } = setUp(
      (scenario) => {
        scenario.checkoutHead = head;
      },
    );

    expect(merge({ dryRun: true })).toBe(1);

    expect(refusals()).toEqual([
      expect.stringContaining(
        `running from ${head}, not main at ${scenario.mainSha}`,
      ),
    ]);
    expect(output()).toContain("PASS    Main: ");
    expect(getWrites()).toEqual([]);
  });

  it("refuses local changes to the command", () => {
    const path = "src/scripts/merge/rules.ts";
    const { merge, refusals, getWrites } = setUp((scenario) => {
      scenario.checkoutStatus = ` M ${path}\n`;
    });

    expect(merge()).toBe(1);
    expect(refusals()).toEqual([expect.stringContaining(path)]);
    expect(getWrites()).toEqual([]);
  });

  it("stops when the checkout changes before the merge", () => {
    const { scenario, merge, run, getWrites, output } = setUp();
    let reads = 0;
    const replaced: RunGh = (args, input) => {
      if (args.some((arg) => arg.includes("mergeCommit")) && ++reads === 2) {
        scenario.checkoutStatus = "?? src/scripts/merge/extra.ts\n";
      }
      return run(args, input);
    };

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("REFUSE  Command checkout");
    expect(getWrites()).toEqual([]);
  });

  it.each([
    ["git failing", () => fail("fatal: not a git repository")],
    ["an unexpected answer", () => "HEAD\n"],
  ])("refuses with %s", (_name, answer) => {
    const { merge, git, output, getWrites } = setUp();
    git.mockImplementation(answer);

    expect(merge()).toBe(1);
    expect(output()).toContain("Command checkout: could not be read");
    expect(getWrites()).toEqual([]);
  });
});

describe("unreadable data", () => {
  const paths = [
    "check-suites",
    "files",
    "compare",
    "git/trees",
    "check-runs",
    "statuses",
    "git/ref",
  ];
  const queries = [
    "mergeCommit",
    "userContentEdits",
    "reviews",
    "reviewThreads",
  ];
  const matches = (args: string[], part: string) =>
    queries.includes(part)
      ? args.some((arg) => arg.includes(part))
      : args[1] !== "graphql" && Boolean(args[1]?.includes(part));

  describe.each([...paths, ...queries])("from %s", (part) => {
    it.each([
      ["gh failing", () => fail("HTTP 500")],
      ["text that is not JSON", () => "<html>"],
      ["an unexpected shape", () => JSON.stringify({ message: "Not Found" })],
    ])("refuses with %s", (_name, answer) => {
      const { merge, run, getWrites, output } = setUp();
      const replaced = intercept(run, (args) =>
        matches(args, part) ? answer() : undefined,
      );

      expect(merge({}, replaced)).toBe(1);
      expect(output()).toContain("could not be read");
      expect(getWrites()).toEqual([]);
    });
  });

  it("refuses a value it does not know", () => {
    const { merge, getWrites, output } = setUp((scenario) => {
      Object.assign(scenario.pullRequest, { mergeable: "MAYBE" });
    });

    expect(merge()).toBe(1);
    expect(output()).toContain(
      "unexpected data at data.repository.pullRequest.mergeable",
    );
    expect(getWrites()).toEqual([]);
  });

  it("refuses more check suites than the list of runs covers", () => {
    const { merge, output } = setUp((scenario) => {
      scenario.checkSuites = 1000;
    });

    expect(merge()).toBe(1);
    expect(output()).toContain("check runs may be incomplete");
  });

  it("refuses a truncated tree", () => {
    const { merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args[1]?.includes("git/trees")
        ? JSON.stringify({ truncated: true, tree: [] })
        : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("may be incomplete");
  });

  it("refuses a GraphQL list shorter than its count", () => {
    const { merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args.some((arg) => arg.includes("reviewThreads"))
        ? JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  connection: {
                    totalCount: 1,
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [],
                  },
                },
              },
            },
          })
        : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("reviewThreads may be incomplete");
  });

  it("refuses check runs that do not add up to their count", () => {
    const { merge, run, output } = setUp();
    const replaced = intercept(run, (args) =>
      args[1]?.includes("check-runs")
        ? JSON.stringify({ total_count: 1, check_runs: [] })
        : undefined,
    );

    expect(merge({}, replaced)).toBe(1);
    expect(output()).toContain("check runs may be incomplete");
  });
});

describe("more than one page", () => {
  it("finds a disallowed file on the second page", () => {
    const paths = Array.from({ length: PAGE_SIZE }, createDocPath);
    const { merge, refusals } = setUp((scenario) => {
      Object.assign(scenario, createFileChanges([...paths, "src/proxy.ts"]));
      scenario.pullRequest.changedFiles = PAGE_SIZE + 1;
    });

    expect(merge()).toBe(1);
    expect(refusals()).toEqual([
      expect.stringContaining("src/proxy.ts is not on the allowed list"),
    ]);
  });

  it("finds a failed status on the second page", () => {
    const failed = createStatus({ state: "failure" });
    const { merge, refusals } = setUp((scenario) => {
      scenario.headChecks.statuses.push(
        ...Array.from({ length: PAGE_SIZE }, () => createStatus()),
        failed,
      );
    });

    expect(merge()).toBe(1);
    expect(refusals()).toEqual([expect.stringContaining(failed.context)]);
  });

  it("finds a failed check run on the second page", () => {
    const failed = createCheckRun({ conclusion: "failure" });
    const { merge, refusals } = setUp((scenario) => {
      scenario.headChecks.runs = [
        ...Array.from({ length: PAGE_SIZE }, () => createCheckRun()),
        failed,
      ];
    });

    expect(merge()).toBe(1);
    expect(refusals()).toEqual([expect.stringContaining(failed.name)]);
  });

  it("follows GraphQL cursors to the last thread, review and edit", () => {
    const { merge, run, refusals } = setUp((scenario) => {
      const head = scenario.pullRequest.headRefOid;
      scenario.graphqlPageSize = 1;
      scenario.threads = [{ isResolved: true }, { isResolved: false }];
      scenario.reviews = [
        scenario.reviews[0]!,
        createReview(3, head, {
          author: createPerson(),
          state: "CHANGES_REQUESTED",
        }),
      ];
      scenario.edits = [
        createEdit(1, createGreptileSection(head)),
        createEdit(2, createGreptileSection(head, 2)),
      ];
    });

    expect(merge()).toBe(1);

    expect(run).toHaveBeenCalledWith(expect.arrayContaining(["cursor=1"]));
    expect(refusals()).toEqual([
      expect.stringContaining("Greptile score: Greptile scored it 2"),
      expect.stringContaining("Review threads: 1 unresolved"),
      expect.stringContaining("Change requests"),
    ]);
  });
});

describe("check-main", () => {
  const [required] = REQUIRED_CHECKS;

  it.each([
    ["healthy", 0, "success"],
    ["broken", 1, "failure"],
    ["waiting", 2, "pending"],
  ] as const)("says main is %s and exits %i", (health, code, state) => {
    const { scenario, run, log, output } = setUp((scenario) => {
      scenario.mainChecks.statuses.push(
        createStatus({
          context: required,
          state,
          id: Number.MAX_SAFE_INTEGER,
        }),
      );
    });

    expect(reportMainHealth(createGitHub(run), log)).toBe(code);
    expect(output()).toContain(`main is ${health}`);
    expect(output()).toContain(scenario.mainSha);
  });

  it("waits when main moves while its checks are being read", () => {
    const { run, log, output } = setUp();
    const moved = createSha();
    let reads = 0;
    const replaced = intercept(run, (args) =>
      args[1]?.endsWith("git/ref/heads/main") && ++reads > 1
        ? JSON.stringify({ object: { sha: moved } })
        : undefined,
    );

    expect(reportMainHealth(createGitHub(replaced), log)).toBe(2);
    expect(output()).toContain(`to ${moved}`);
  });

  it("has its own exit code when main cannot be read", () => {
    const { run, log, output } = setUp();
    const replaced = intercept(run, () => fail("HTTP 401"));

    expect(reportMainHealth(createGitHub(replaced), log)).toBe(3);
    expect(output()).toContain("could not be read: HTTP 401");
  });
});
