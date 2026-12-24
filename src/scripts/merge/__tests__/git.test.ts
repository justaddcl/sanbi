/** @jest-environment node */
import { faker } from "@faker-js/faker";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createRunGit, readCheckout } from "../git";

// Real git, because the paths it is asked about are the thing under test.
const COMMAND_FOLDER = "src/scripts/merge";
const committed = [
  `${COMMAND_FOLDER}/rules.ts`,
  "package.json",
  "pnpm-lock.yaml",
  "src/app/page.tsx",
];

let root: string;

const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      root,
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { encoding: "utf8" },
  );

const write = (file: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), faker.string.uuid());
};

const read = () => readCheckout(createRunGit(path.join(root, COMMAND_FOLDER)));

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "merge-checkout-"));
  git("init", "--quiet");
  committed.forEach(write);
  git("add", ".");
  git("commit", "--quiet", "-m", faker.git.commitMessage());
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it("reads HEAD, with no changes in a clean checkout", () => {
  expect(read()).toEqual({
    head: git("rev-parse", "HEAD").trim(),
    changes: [],
  });
});

it.each([
  ["a changed file of the command", `${COMMAND_FOLDER}/rules.ts`, false],
  ["a staged change", `${COMMAND_FOLDER}/rules.ts`, true],
  ["an untracked file beside it", `${COMMAND_FOLDER}/rules.js`, false],
  ["an untracked folder of scripts", "src/scripts/other/new.ts", false],
  ["a changed package.json", "package.json", false],
  ["a changed lockfile", "pnpm-lock.yaml", false],
])("lists %s", (_name, file, staged) => {
  write(file);
  if (staged) {
    git("add", file);
  }

  expect(read().changes).toEqual([expect.stringContaining(file)]);
});

it("does not list changes elsewhere", () => {
  write("src/app/page.tsx");
  write("docs/new.md");

  expect(read().changes).toEqual([]);
});
