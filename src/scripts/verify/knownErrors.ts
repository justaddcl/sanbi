/**
 * Console errors that main already logs. Reports list them separately, so
 * they do not hide a new error or fail an unrelated change. Match narrowly, and
 * delete the entry with the bug.
 */
const knownErrors = [
  {
    pattern:
      /^console: Query data cannot be undefined\..*\[\["song","getLastPlayInstance"\]/,
    reason: "song.getLastPlayInstance returns undefined for an unplayed song.",
  },
  {
    pattern:
      /^console: `DialogContent` requires a `DialogTitle` for the component/,
    reason: "The Add to a set dialog logs a missing title.",
  },
  {
    pattern:
      /^console: Cannot update a component .* DevTool Controller Controller$/,
    reason: "React Hook Form's development panel updates while rendering.",
  },
];

export const findKnownError = (error: string) =>
  knownErrors.find(({ pattern }) => pattern.test(error));
