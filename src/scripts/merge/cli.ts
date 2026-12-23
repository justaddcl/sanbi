import { type Command, parseCommand, USAGE } from "./args";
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
  return command.kind === "check-main"
    ? reportMainHealth(github, log)
    : mergePullRequest(github, command.options, log);
};

process.exitCode = main(process.argv.slice(2));
