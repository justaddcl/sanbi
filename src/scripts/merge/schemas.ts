import { z } from "zod";

/** Commit and tree IDs go into URLs and gh arguments, so accept nothing else. */
export const shaSchema = z.string().regex(/^[0-9a-f]{40}$/);

const actorSchema = z
  .object({ __typename: z.string(), login: z.string() })
  .nullable();

export const pullRequestSchema = z.object({
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  isDraft: z.boolean(),
  baseRefName: z.string(),
  headRefOid: shaSchema,
  isCrossRepository: z.boolean(),
  headRepository: z.object({ nameWithOwner: z.string() }).nullable(),
  mergeable: z.enum(["MERGEABLE", "CONFLICTING", "UNKNOWN"]),
  mergeCommit: z.object({ oid: shaSchema }).nullable(),
  changedFiles: z.number().int().nonnegative(),
  body: z.string(),
});

/** One saved version of a description. `diff` holds the whole text. */
export const editSchema = z.object({
  editedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
  editor: actorSchema,
  diff: z.string().nullable(),
});

export const reviewSchema = z.object({
  state: z.enum([
    "PENDING",
    "COMMENTED",
    "APPROVED",
    "CHANGES_REQUESTED",
    "DISMISSED",
  ]),
  submittedAt: z.iso.datetime().nullable(),
  author: actorSchema,
  commit: z.object({ oid: shaSchema }).nullable(),
});

export const threadSchema = z.object({ isResolved: z.boolean() });

export const changedFileSchema = z.object({
  filename: z.string().min(1),
  previous_filename: z.string().min(1).optional(),
  status: z.enum([
    "added",
    "removed",
    "modified",
    "renamed",
    "copied",
    "changed",
    "unchanged",
  ]),
});

export const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string(),
      mode: z.string(),
      type: z.enum(["blob", "tree", "commit"]),
      sha: shaSchema,
    }),
  ),
});

export const checkRunSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  status: z.enum([
    "queued",
    "in_progress",
    "completed",
    "waiting",
    "requested",
    "pending",
  ]),
  conclusion: z
    .enum([
      "success",
      "failure",
      "neutral",
      "cancelled",
      "skipped",
      "timed_out",
      "action_required",
      "stale",
      "startup_failure",
    ])
    .nullable(),
  app: z.object({ slug: z.string() }).nullable(),
  check_suite: z.object({ id: z.number().int() }).nullable(),
});

export const statusSchema = z.object({
  id: z.number().int(),
  context: z.string(),
  state: z.enum(["error", "failure", "pending", "success"]),
});

export type PullRequest = z.infer<typeof pullRequestSchema>;
export type Edit = z.infer<typeof editSchema>;
export type Review = z.infer<typeof reviewSchema>;
export type Thread = z.infer<typeof threadSchema>;
export type ChangedFile = z.infer<typeof changedFileSchema>;
export type TreeEntry = z.infer<typeof treeSchema>["tree"][number];
export type CheckRun = z.infer<typeof checkRunSchema>;
export type CommitStatus = z.infer<typeof statusSchema>;
export type Checks = { runs: CheckRun[]; statuses: CommitStatus[] };
