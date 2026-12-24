/** @jest-environment node */
import { createSha } from "@testUtils/generators/createSha";
import {
  createGreptileSection,
  createPerson,
  createPullRequest,
  createRatingBlock,
  createReview,
} from "@testUtils/models/merge/fixtures";

import {
  checkAuthorRatings,
  checkCallerRatings,
  checkChangeRequests,
  checkCheckout,
  checkPullRequestState,
  checkThreads,
} from "../rules";

describe("command checkout", () => {
  const main = createSha();

  it("passes at main with no local changes", () => {
    expect(checkCheckout({ head: main, changes: [] }, main).passed).toBe(true);
  });

  it("says both when it is elsewhere and changed", () => {
    const head = createSha();
    const path = "package.json";

    const verdict = checkCheckout({ head, changes: [` M ${path}`] }, main);

    expect(verdict.passed).toBe(false);
    expect(verdict.reason).toContain(head);
    expect(verdict.reason).toContain(`changes to ${path}`);
  });
});

describe("pull request state", () => {
  it("passes an open pull request from this repository", () => {
    expect(checkPullRequestState(createPullRequest()).passed).toBe(true);
  });

  it.each([
    ["closed", { state: "CLOSED" }],
    ["merged", { state: "MERGED" }],
    ["a draft", { isDraft: true }],
    ["another base", { baseRefName: "release" }],
    ["a fork", { isCrossRepository: true }],
    [
      "another repository",
      { headRepository: { nameWithOwner: "someone/sanbi" } },
    ],
    ["a deleted repository", { headRepository: null }],
    ["conflicts", { mergeable: "CONFLICTING" }],
    ["unknown mergeability", { mergeable: "UNKNOWN" }],
  ] as const)("refuses %s", (_name, overrides) => {
    expect(checkPullRequestState(createPullRequest(overrides)).passed).toBe(
      false,
    );
  });
});

describe("the caller's ratings", () => {
  const head = createSha();

  it("passes low and low for the head commit", () => {
    expect(
      checkCallerRatings(
        { risk: "low", blastRadius: "low", reviewed: head },
        head,
      ).passed,
    ).toBe(true);
  });

  it.each([undefined, createSha(), head.slice(0, 7)])(
    "refuses ratings for the commit %s",
    (reviewed) => {
      const verdict = checkCallerRatings(
        { risk: "low", blastRadius: "low", reviewed },
        head,
      );

      expect(verdict.passed).toBe(false);
      expect(verdict.reason).toContain(head);
    },
  );

  it.each([
    {},
    { risk: "low" },
    { blastRadius: "low" },
    { risk: "medium", blastRadius: "low" },
    { risk: "low", blastRadius: "high" },
    { risk: "Low", blastRadius: "low" },
  ])("refuses %o", (ratings) => {
    expect(
      checkCallerRatings({ ...ratings, reviewed: head }, head).passed,
    ).toBe(false);
  });
});

describe("the author's ratings", () => {
  const check = (body: string) =>
    checkAuthorRatings(createPullRequest({ body })).passed;

  it("passes Low and Low, with Windows line endings", () => {
    expect(check(`${createRatingBlock()}\r\n**Undo:** Revert.\r\n`)).toBe(true);
  });

  it("does not read Greptile's section", () => {
    const section = createGreptileSection(createSha());

    expect(
      check(`${createRatingBlock()}\n${section}\n${createRatingBlock("High")}`),
    ).toBe(true);
  });

  it.each([
    ["medium risk", createRatingBlock("Medium")],
    ["high blast radius", createRatingBlock("Low", "High")],
    ["no block", "## Summary"],
    ["an empty description", ""],
    ["a block that is not first", `Notes\n${createRatingBlock()}`],
    ["a quoted block", `\`\`\`\n${createRatingBlock()}\n\`\`\``],
    ["a second block", `${createRatingBlock()}\n${createRatingBlock("High")}`],
    ["a hedged rating", createRatingBlock("Low to Medium")],
    ["the unfilled template", createRatingBlock("Low, Medium or High")],
  ])("refuses %s", (_name, body) => {
    expect(check(body)).toBe(false);
  });
});

describe("review threads", () => {
  it("passes when every thread is resolved", () => {
    expect(checkThreads([{ isResolved: true }]).passed).toBe(true);
  });

  it("refuses an unresolved thread", () => {
    expect(
      checkThreads([{ isResolved: true }, { isResolved: false }]).passed,
    ).toBe(false);
  });
});

describe("change requests", () => {
  const author = createPerson();
  const request = createReview(1, createSha(), {
    author,
    state: "CHANGES_REQUESTED",
  });

  it.each(["COMMENTED", "APPROVED"] as const)(
    "refuses one that only someone else follows with %s",
    (state) => {
      const other = createReview(2, createSha(), {
        author: createPerson(),
        state,
      });

      expect(checkChangeRequests([request, other]).reason).toContain(
        author.login,
      );
    },
  );

  it("is not withdrawn by a later comment", () => {
    const comment = createReview(2, createSha(), {
      author,
      state: "COMMENTED",
    });

    expect(checkChangeRequests([request, comment]).passed).toBe(false);
  });

  it("is withdrawn by the same person's approval", () => {
    const approval = createReview(2, createSha(), { author });

    expect(checkChangeRequests([request, approval]).passed).toBe(true);
  });
});
