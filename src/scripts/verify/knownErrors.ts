/**
 * Console errors that main already logs. Reports list them separately, so
 * they do not hide a new error or fail an unrelated change. Match narrowly, and
 * delete the entry with the bug.
 */
const knownErrors: {
  pattern: RegExp;
  reason: string;
  /** The only mapped feature with the bug, when the message names no source. */
  feature?: string;
}[] = [
  {
    pattern:
      /^console: Query data cannot be undefined\..*\[\["song","getLastPlayInstance"\]/,
    reason: "song.getLastPlayInstance returns undefined for an unplayed song.",
  },
  {
    pattern:
      /^console: `DialogContent` requires a `DialogTitle` for the component/,
    reason: "The Add to a set dialog logs a missing title.",
    feature: "add-song-to-set",
  },
  {
    pattern:
      /^console: Cannot update a component .* DevTool Controller Controller$/,
    reason: "React Hook Form's development panel updates while rendering.",
  },
];

export const findKnownError = (error: string, featureSlug: string) =>
  knownErrors.find(
    ({ pattern, feature }) =>
      pattern.test(error) && (!feature || feature === featureSlug),
  );
