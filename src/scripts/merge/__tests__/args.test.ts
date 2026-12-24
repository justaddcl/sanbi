/** @jest-environment node */
import { createSha } from "@testUtils/generators/createSha";
import { createNumber } from "@testUtils/models/merge/fixtures";

import { parseCommand } from "../args";

const number = createNumber();

it("reads the pull request, ratings and breaks", () => {
  const breaks = "removed the guard, reported FAILED";
  const reviewed = createSha();

  expect(
    parseCommand([
      String(number),
      "--reviewed",
      reviewed,
      "--risk",
      "low",
      "--blast-radius",
      "low",
      "--breaks-confirmed",
      breaks,
      "--dry-run",
    ]),
  ).toEqual({
    kind: "merge",
    options: {
      number,
      dryRun: true,
      reviewed,
      risk: "low",
      blastRadius: "low",
      breaksConfirmed: breaks,
    },
  });
});

it("reads --check-main", () => {
  expect(parseCommand(["--check-main"])).toEqual({ kind: "check-main" });
});

it.each([
  [[]],
  [["0"]],
  [["-1"]],
  [["1.5"]],
  [["1e3"]],
  [["0x10"]],
  [[" 1"]],
  [["12abc"]],
  [["9007199254740993"]],
  [["https://github.com/justaddcl/sanbi/pull/1"]],
  [["1; echo"]],
  [["1", "2"]],
  [["1", "--admin"]],
  [["1", "--auto"]],
  [["1", "--risk"]],
  [["--check-main", "1"]],
  [["--check-main", "--dry-run"]],
])("rejects %j", (args) => {
  expect(() => parseCommand(args)).toThrow();
});
