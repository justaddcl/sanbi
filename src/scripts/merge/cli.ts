import { type Command, parseCommand, USAGE } from "./args";
import { createRunGit } from "./git";
import { createGitHub, runGh } from "./github";
import { mergePullRequest, reportMainHealth } from "./merge";

const USAGE_EXIT_CODE = 64;

const log = (line: string) => console.log(line);

const main = (args: string[]) => {
  let command: Command;
  try {
    command = parseCommand(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n${USAGE}`);
    return USAGE_EXIT_CODE;
  }
  const github = createGitHub(runGh);
  if (command.kind === "check-main") {
    return reportMainHealth(github, log);
  }
  // The checkout that holds this code, wherever it was started from.
  const git = createRunGit(import.meta.dirname);
  return mergePullRequest(github, git, command.options, log);
};

process.exitCode = main(process.argv.slice(2));
