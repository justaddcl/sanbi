/** @jest-environment node */
import { createSha } from "@testUtils/generators/createSha";
import {
  createEdit,
  createGreptileSection,
  createPerson,
  createReview,
} from "@testUtils/models/merge/fixtures";

import { checkGreptileApproval, checkGreptileScore } from "../greptile";

const head = createSha();
const earlier = createSha();
const passing = createGreptileSection(head);
const person = { editor: createPerson() };

describe("approval", () => {
  it("passes when the latest review approves the head commit", () => {
    const reviews = [
      createReview(1, head, { state: "COMMENTED" }),
      createReview(2, head),
    ];

    expect(checkGreptileApproval(reviews, head).passed).toBe(true);
  });

  it.each([
    ["there is none", []],
    ["it approved an earlier push", [createReview(1, earlier)]],
    [
      "a later review only comments",
      [createReview(1, head), createReview(2, head, { state: "COMMENTED" })],
    ],
    ["it was dismissed", [createReview(1, head, { state: "DISMISSED" })]],
    [
      "a person with the same name approved",
      [
        createReview(1, head, {
          author: { __typename: "User", login: "greptile-apps" },
        }),
      ],
    ],
  ])("refuses when %s", (_name, reviews) => {
    expect(checkGreptileApproval(reviews, head).passed).toBe(false);
  });
});

describe("score", () => {
  it("passes on Greptile's own score for the head commit", () => {
    const edits = [createEdit(1, passing)];

    expect(checkGreptileScore(edits, head).passed).toBe(true);
  });

  it("ignores a description that was overwritten afterwards", () => {
    const edits = [createEdit(2, "", person), createEdit(1, passing)];

    expect(checkGreptileScore(edits, head).passed).toBe(true);
  });

  it("passes when a person saved Greptile's section unchanged", () => {
    const edits = [
      createEdit(1, passing),
      createEdit(2, `${createSha()}\n${passing}`, person),
      createEdit(3, passing),
    ];

    expect(checkGreptileScore(edits, head).passed).toBe(true);
  });

  it("uses Greptile's newest edit", () => {
    const edits = [
      createEdit(2, createGreptileSection(head, 3)),
      createEdit(1, passing),
    ];

    expect(checkGreptileScore(edits, head).reason).toContain("scored it 3");
  });

  it("refuses a score for an earlier push", () => {
    const edits = [createEdit(1, createGreptileSection(earlier))];

    expect(checkGreptileScore(edits, head).reason).toContain(earlier);
  });

  it("refuses a score that only a person wrote", () => {
    const edits = [createEdit(1, passing, person)];

    expect(checkGreptileScore(edits, head).passed).toBe(false);
  });

  it.each([
    ["raised the score", createGreptileSection(head, 4)],
    ["moved the reviewed commit", createGreptileSection(earlier)],
  ])("refuses when a person %s and Greptile kept it", (_name, original) => {
    const edits = [
      createEdit(1, original),
      createEdit(2, passing, person),
      createEdit(3, passing),
    ];

    expect(checkGreptileScore(edits, head).reason).toContain(
      "someone other than Greptile",
    );
  });

  it("assumes a person's edit came first in the same second", () => {
    const edits = [createEdit(1, passing), createEdit(1, passing, person)];

    expect(checkGreptileScore(edits, head).passed).toBe(false);
  });

  it.each([
    ["was deleted", { deletedAt: new Date().toISOString() }],
    ["has no text", { diff: null }],
  ])("refuses when a version %s", (_name, overrides) => {
    const edits = [createEdit(1, passing), createEdit(2, passing, overrides)];

    expect(checkGreptileScore(edits, head).reason).toContain("deleted");
  });

  // Greptile's edit saves the whole description, with whatever its author
  // had already written there.
  it.each([
    ["a whole section", passing],
    ["a bare score", "<!-- greptile_confidence_score:5 -->"],
    [
      "a reviewed commit",
      `Last reviewed commit: [x](https://github.com/justaddcl/sanbi/commit/${head})`,
    ],
  ])(
    "refuses when Greptile carried along %s the author planted",
    (_n, text) => {
      const real = createGreptileSection(head, 3);
      const edits = [
        createEdit(1, text, person),
        createEdit(2, `${text}\n\n${real}`),
      ];

      expect(checkGreptileScore(edits, head).passed).toBe(false);
    },
  );

  it("refuses a second reviewed commit line inside the section", () => {
    const planted = passing.replace(
      "<sub>",
      `Last reviewed commit: ${earlier}\n<sub>`,
    );

    expect(checkGreptileScore([createEdit(1, planted)], head).passed).toBe(
      false,
    );
  });

  it("says both when the score is low and for an earlier push", () => {
    const edits = [createEdit(1, createGreptileSection(earlier, 4))];

    const { reason } = checkGreptileScore(edits, head);

    expect(reason).toContain("scored it 4");
    expect(reason).toContain(earlier);
  });

  const withoutScore = passing.replace(/<!-- greptile_confidence.*-->/, "");
  const withoutCommit = passing.replace(/<sub>.*<\/sub>/, "");

  it.each([
    ["there are no edits", []],
    ["the section has no score", [createEdit(1, withoutScore)]],
    ["the section names no commit", [createEdit(1, withoutCommit)]],
    ["there are two sections", [createEdit(1, `${passing}\n${passing}`)]],
    [
      "a second score sits outside the section",
      [createEdit(1, `<!-- greptile_confidence_score:5 -->\n${passing}`)],
    ],
    [
      "the section is cut short",
      [createEdit(1, passing.replace("<!-- /greptile_comment -->", ""))],
    ],
    [
      "the footer links two commits",
      [
        createEdit(
          1,
          passing.replace(
            "</sub>",
            ` (https://github.com/justaddcl/sanbi/commit/${earlier})</sub>`,
          ),
        ),
      ],
    ],
  ])("refuses when %s", (_name, edits) => {
    expect(checkGreptileScore(edits, head).passed).toBe(false);
  });
});
