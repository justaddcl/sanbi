import { findUnpublishableText } from "./breaksText";
import { pass, refuse, type Verdict } from "./policy";
import { type ChangedFile, type TreeEntry } from "./schemas";

const ALLOWED_PATHS = [
  /^docs\/(?:[^/]+\/)*[^/]+\.md$/,
  // Not src/scripts, which holds this command, or src/testUtils.
  /^src\/(?!scripts\/|testUtils\/)(?:[^/]+\/)*__tests__\/(?:[^/]+\/)*[^/]+\.(?:test|spec)\.tsx?$/,
  /^tests\/e2e\/(?:[^/]+\/)*[^/]+\.spec\.ts$/,
  /^\.agents\/skills\/verify-sanbi\/features\/[^/]+\.md$/,
  /^\.agents\/skills\/verify-sanbi\/journeys\/[^/]+\.journey\.ts$/,
];

/** Agent tools read these wherever they are, so they are never just docs. */
const INSTRUCTION_FILE =
  /(?:^|\/)(?:agents|claude|claude\.local|gemini|skill)\.md$/i;
const ALLOWED_HIDDEN_PREFIX = ".agents/skills/verify-sanbi/";

const TEST_OR_JOURNEY =
  /(?:^|\/)__tests__\/|\.(?:test|spec)\.[cm]?[jt]sx?$|\.journey\.ts$/;

const REGULAR_FILE_MODE = "100644";

export const isAllowedPath = (path: string) => {
  const rest = path.startsWith(ALLOWED_HIDDEN_PREFIX)
    ? path.slice(ALLOWED_HIDDEN_PREFIX.length)
    : path;
  return (
    !INSTRUCTION_FILE.test(path) &&
    !rest.split("/").some((segment) => segment.startsWith(".")) &&
    ALLOWED_PATHS.some((pattern) => pattern.test(path))
  );
};

const getPaths = ({ filename, previous_filename }: ChangedFile) =>
  previous_filename ? [previous_filename, filename] : [filename];

export type FileChanges = {
  files: ChangedFile[];
  /** How many files GitHub says the pull request changes. */
  changedFiles: number;
  /** The trees where the branch left main, of the head commit, and of main now. */
  baseTree: TreeEntry[];
  headTree: TreeEntry[];
  mainTree: TreeEntry[];
};

const indexTree = (tree: TreeEntry[]) =>
  new Map(
    tree
      .filter(({ type }) => type !== "tree")
      .map((entry) => [entry.path, entry]),
  );

const isSameEntry = (a: TreeEntry | undefined, b: TreeEntry | undefined) =>
  a?.sha === b?.sha && a?.mode === b?.mode;

const listDirectories = (tree: TreeEntry[]) =>
  new Set(tree.filter(({ type }) => type === "tree").map(({ path }) => path));

const getParents = (path: string) =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, index, parts) => parts.slice(0, index + 1).join("/"));

export const checkFiles = ({
  files,
  changedFiles,
  baseTree,
  headTree,
  mainTree,
}: FileChanges): Verdict => {
  if (files.length === 0 || files.length !== changedFiles) {
    return refuse(
      `GitHub listed ${files.length} of ${changedFiles} changed files, so the list may be incomplete`,
    );
  }
  const base = indexTree(baseTree);
  const head = indexTree(headTree);
  const main = indexTree(mainTree);
  const baseDirectories = listDirectories(baseTree);
  const mainDirectories = listDirectories(mainTree);

  const problems = files.flatMap((file) => {
    const { filename, status } = file;
    const disallowed = getPaths(file).filter((path) => !isAllowedPath(path));
    if (disallowed.length > 0) {
      return [`${disallowed.join(" and ")} is not on the allowed list`];
    }
    if (status !== "added" && status !== "modified") {
      return [`${getPaths(file).join(" to ")} is ${status}`];
    }
    const before = base.get(filename);
    const after = head.get(filename);
    if (after?.type !== "blob" || after.mode !== REGULAR_FILE_MODE) {
      return [
        `${filename} is not a regular file (mode ${after?.mode ?? "unknown"})`,
      ];
    }
    if (status === "added" ? before : before?.mode !== REGULAR_FILE_MODE) {
      return [`${filename} changes its type or mode`];
    }
    // A merge follows files and folders that main has moved, so the change
    // could land on a path that is not on the list.
    if (
      !isSameEntry(main.get(filename), before) ||
      getParents(filename).some(
        (parent) => baseDirectories.has(parent) && !mainDirectories.has(parent),
      )
    ) {
      return [
        `${filename} or its folder has changed on main since the branch left it, so update the branch`,
      ];
    }
    return [];
  });
  if (problems.length > 0) {
    return refuse(problems.join("; "));
  }

  // The list is fetched separately from the commits, so hold them to each other.
  const listed = new Set(files.map(({ filename }) => filename));
  const differing = [...new Set([...base.keys(), ...head.keys()])].filter(
    (path) => !isSameEntry(base.get(path), head.get(path)),
  );
  if (
    listed.size !== files.length ||
    differing.length !== listed.size ||
    !differing.every((path) => listed.has(path))
  ) {
    return refuse(
      "GitHub's list of changed files does not match the commit that would be merged",
    );
  }
  return pass(`${files.length} changed, all on the allowed list`);
};

/**
 * The command cannot tell whether a check was ever seen to fail, so it asks the
 * caller and records what they say.
 */
export const checkBreaks = (
  files: ChangedFile[],
  breaksConfirmed: string | undefined,
): Verdict => {
  // Judged whenever it is given, because a merge would post it.
  const problem =
    breaksConfirmed === undefined
      ? undefined
      : findUnpublishableText(breaksConfirmed);
  if (problem) {
    return refuse(`--breaks-confirmed cannot be used: ${problem}`);
  }
  const tests = files.filter((file) =>
    getPaths(file).some((path) => TEST_OR_JOURNEY.test(path)),
  );
  if (tests.length === 0) {
    return pass("no test or journey changed");
  }
  const text = breaksConfirmed?.trim();
  if (!text) {
    return refuse(
      `${tests.length} test or journey files changed, so --breaks-confirmed must say what was broken and that it reported FAILED`,
    );
  }
  return pass(`recorded as given, which this command cannot check: ${text}`);
};
