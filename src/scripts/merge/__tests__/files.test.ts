/** @jest-environment node */
import {
  createDocPath,
  createFileChanges,
  createTestPath,
  createTreeEntry,
} from "@testUtils/models/merge/fixtures";

import { checkBreaks, checkFiles, isAllowedPath } from "../files";

it.each([
  "docs/e2e.md",
  "docs/decisions/adr/one.md",
  "src/lib/__tests__/date.test.ts",
  "src/modules/songs/__tests__/forms/SongForm.test.tsx",
  "src/app/(app)/[organization]/__tests__/page.spec.tsx",
  "tests/e2e/sets/set-detail.authenticated.spec.ts",
  "tests/e2e/smoke.spec.ts",
  ".agents/skills/verify-sanbi/features/README.md",
  ".agents/skills/verify-sanbi/journeys/permissions.journey.ts",
])("allows %s", (path) => {
  expect(isAllowedPath(path)).toBe(true);
});

it.each([
  "AGENTS.md",
  "README.md",
  "docs/AGENTS.md",
  "docs/nested/claude.md",
  "docs/CLAUDE.local.md",
  "docs/skills/SKILL.md",
  "docs/.claude/agents/reviewer.md",
  "docs/diagram.png",
  "docs/page.mdx",
  ".cursor/rules/sanbi-rules.mdc",
  ".agents/skills/verify-sanbi/SKILL.md",
  ".agents/skills/verify-sanbi/features/AGENTS.md",
  ".agents/skills/verify-sanbi/features/nested/one.md",
  ".agents/skills/verify-sanbi/journeys/helpers.ts",
  ".agents/skills/verify-sanbi/journeys/proof.ts",
  ".agents/skills/verify-sanbi/playwright.config.ts",
  ".agents/skills/other/features/one.md",
  "src/testUtils/generators/createUuid.ts",
  "src/testUtils/fixtures/__tests__/fixtures.test.ts",
  "src/scripts/merge/__tests__/files.test.ts",
  "src/scripts/verify/share.ts",
  "src/scripts/e2e.ts",
  "src/lib/__tests__/helpers.ts",
  "src/lib/__tests__/__mocks__/client.ts",
  "src/lib/date.test.ts",
  "src/server/db/schema.ts",
  "src/proxy.ts",
  "tests/e2e/fixtures.ts",
  "tests/e2e/global.setup.ts",
  "package.json",
  "pnpm-lock.yaml",
  "playwright.config.ts",
  "jest.config.ts",
  ".circleci/config.yml",
  ".github/workflows/storybook.yml",
  ".claude/settings.json",
])("refuses %s", (path) => {
  expect(isAllowedPath(path)).toBe(false);
});

describe("changed files", () => {
  it.each(["added", "modified"] as const)("passes when %s", (status) => {
    const changes = createFileChanges([createDocPath()], status);

    expect(checkFiles(changes).passed).toBe(true);
  });

  it.each(["removed", "renamed", "copied", "changed"] as const)(
    "refuses a %s file",
    (status) => {
      const changes = createFileChanges();
      changes.files = [{ ...changes.files[0]!, status }];

      const verdict = checkFiles(changes);

      expect(verdict.passed).toBe(false);
      expect(verdict.reason).toContain(status);
    },
  );

  it("refuses a rename from a path that is not allowed", () => {
    const changes = createFileChanges();
    const previous = "src/proxy.ts";
    changes.files = [
      { ...changes.files[0]!, previous_filename: previous, status: "renamed" },
    ];

    expect(checkFiles(changes).reason).toContain(
      `${previous} is not on the allowed list`,
    );
  });

  it.each([
    ["a new symlink", "added", { mode: "120000" }],
    ["a new executable", "added", { mode: "100755" }],
    ["a submodule", "added", { mode: "160000", type: "commit" }],
    ["a file that became a symlink", "modified", { mode: "120000" }],
  ] as const)("refuses %s", (_name, status, entry) => {
    const path = createDocPath();
    const changes = createFileChanges([path], status);
    changes.headTree = [changes.headTree[0]!, createTreeEntry(path, entry)];

    expect(checkFiles(changes).passed).toBe(false);
  });

  it("refuses a file whose mode was changed back to normal", () => {
    const path = createDocPath();
    const changes = createFileChanges([path]);
    changes.baseTree = [
      changes.baseTree[0]!,
      createTreeEntry(path, { mode: "100755" }),
    ];

    expect(checkFiles(changes).reason).toContain("changes its type or mode");
  });

  it.each([
    ["moved it", "modified"],
    ["changed it", "modified"],
    ["added the same path", "added"],
  ] as const)("refuses a file when main has %s", (name, status) => {
    const path = createDocPath();
    const changes = createFileChanges([path], status);
    const others = changes.mainTree.filter((entry) => entry.path !== path);
    changes.mainTree =
      name === "moved it" ? others : [...others, createTreeEntry(path)];

    expect(checkFiles(changes).reason).toContain("changed on main");
  });

  it("refuses a new file when main has moved its folder", () => {
    const path = createDocPath();
    const changes = createFileChanges([path], "added");
    const folder = createTreeEntry(path.slice(0, path.lastIndexOf("/")), {
      mode: "040000",
      type: "tree",
    });
    changes.baseTree.push(folder);
    changes.headTree.push(folder);

    expect(checkFiles(changes).reason).toContain("changed on main");
    changes.mainTree.push(folder);
    expect(checkFiles(changes).passed).toBe(true);
  });

  it("refuses a list shorter than GitHub's count", () => {
    const changes = createFileChanges();
    changes.changedFiles += 1;

    expect(checkFiles(changes).reason).toContain("may be incomplete");
  });

  it("refuses an empty list", () => {
    expect(checkFiles(createFileChanges([])).passed).toBe(false);
  });

  it("refuses a commit that changes a file the list leaves out", () => {
    const changes = createFileChanges();
    changes.headTree.push(createTreeEntry("src/proxy.ts"));

    expect(checkFiles(changes).reason).toContain("does not match the commit");
  });

  it("refuses a list that names a file twice", () => {
    const changes = createFileChanges();
    changes.files.push(changes.files[0]!);
    changes.changedFiles = changes.files.length;

    expect(checkFiles(changes).passed).toBe(false);
  });
});

describe("deliberate breaks", () => {
  const asFiles = (path: string) => createFileChanges([path]).files;
  const journey = ".agents/skills/verify-sanbi/journeys/permissions.journey.ts";

  it.each([createTestPath(), "tests/e2e/smoke.spec.ts", journey])(
    "asks about %s",
    (path) => {
      expect(checkBreaks(asFiles(path), undefined).passed).toBe(false);
      expect(checkBreaks(asFiles(path), "   ").passed).toBe(false);
    },
  );

  it("records the text and says it cannot check it", () => {
    const text = `${createDocPath()} reported FAILED`;

    const verdict = checkBreaks(asFiles(createTestPath()), text);

    expect(verdict.passed).toBe(true);
    expect(verdict.reason).toContain("cannot check");
    expect(verdict.reason).toContain(text);
  });

  it("does not ask when only docs changed", () => {
    expect(checkBreaks(asFiles(createDocPath()), undefined).passed).toBe(true);
  });
});
