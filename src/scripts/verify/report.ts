import { z } from "zod";

import { findKnownError } from "./knownErrors";

export const viewports = {
  desktop: { width: 1280, height: 720 },
  mobile: { width: 390, height: 844 },
} as const;

export type ViewportName = keyof typeof viewports;

export const viewportNames = Object.keys(viewports) as ViewportName[];

export const journeyResultSchema = z.object({
  viewport: z.enum(["desktop", "mobile"]),
  journey: z.string(),
  passed: z.boolean(),
  /** Why the journey failed, whether or not a check was running. */
  error: z.string().optional(),
  checks: z.array(
    z.object({
      id: z.string(),
      passed: z.boolean(),
      evidence: z.array(z.string()),
    }),
  ),
  runtimeErrors: z.array(z.string()),
  /** Requests the journey expected the API to refuse, and that it did. */
  refusals: z.array(z.string()),
  /** Folder in the private journey output that holds the recording. */
  output: z.string().regex(/^\w[\w.-]*$/),
  /** True if the test account was visible at any point in the journey. */
  showedPrivateText: z.boolean(),
});

export type JourneyResult = z.infer<typeof journeyResultSchema>;

export type MappedFeature = {
  slug: string;
  title: string;
  checks: { id: string; description: string }[];
};

/** Reads the checks a feature must prove from its map file. */
export const parseFeatureMap = (
  slug: string,
  markdown: string,
): MappedFeature => {
  const title = /^# (.+)$/m.exec(markdown)?.[1];
  const section = /^## Sub-features\n([\s\S]*?)(?=^## )/m.exec(markdown)?.[1];
  const checks = [...(section ?? "").matchAll(/^- `([a-z0-9-]+)` (.+)$/gm)].map(
    ([, id = "", description = ""]) => ({ id, description }),
  );
  if (!title || checks.length === 0) {
    throw new Error(
      `features/${slug}.md needs an H1 and a Sub-features list of checks.`,
    );
  }
  return { slug, title, checks };
};

export const REDACTED = "[redacted]";

/** Removes credentials and account details before text is kept as evidence. */
export const redact = (text: string, privateValues: string[] = []) => {
  const withoutPrivateValues = privateValues
    .filter(Boolean)
    .reduce((result, value) => result.replaceAll(value, REDACTED), text);
  return withoutPrivateValues
    .replace(/(https?:\/\/[^\s?#"'<>)]+)[?#][^\s"'<>)]*/g, `$1?${REDACTED}`)
    .replace(/\b(postgres(?:ql)?:\/\/)[^\s@/]+@/g, `$1${REDACTED}@`)
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, REDACTED)
    .replace(/\b(?:sk|pk)_(?:test|live)_\w+/g, REDACTED);
};

type CheckOutcome = {
  id: string;
  description: string;
  viewport: ViewportName;
  status: "verified" | "failed" | "not verified";
  detail?: string;
  evidence: string[];
};

type ReportInput = {
  feature: MappedFeature;
  /** Viewports this run was asked to drive. */
  driven: ViewportName[];
  journeys: JourneyResult[];
  /** False when Playwright failed, even if no journey recorded a failure. */
  runnerPassed: boolean;
  /** Facts about the instance, shown at the top of the report. */
  context: Record<string, string>;
};

const getOutcome = (
  { id, description }: MappedFeature["checks"][number],
  viewport: ViewportName,
  { driven, journeys }: ReportInput,
): CheckOutcome => {
  const base = { id, description, viewport, evidence: [] };
  if (!driven.includes(viewport)) {
    return { ...base, status: "not verified", detail: "Viewport not run" };
  }
  const attempts = journeys
    .filter((journey) => journey.viewport === viewport)
    .flatMap((journey) =>
      journey.checks
        .filter((check) => check.id === id)
        .map((check) => ({ ...check, error: journey.error })),
    );
  const evidence = attempts.flatMap((attempt) => attempt.evidence);
  const failure = attempts.find((attempt) => !attempt.passed);
  if (failure) {
    return { ...base, evidence, status: "failed", detail: failure.error };
  }
  if (attempts.length > 0) {
    const hasProof = attempts.every((attempt) =>
      [".png", ".aria.txt"].every((extension) =>
        attempt.evidence.some((file) => file.endsWith(extension)),
      ),
    );
    if (!hasProof) {
      return {
        ...base,
        evidence,
        status: "not verified",
        detail: "Passed, but is missing a screenshot or ARIA snapshot",
      };
    }
    return { ...base, evidence, status: "verified" };
  }
  return {
    ...base,
    status: "not verified",
    detail: "Never reached. An earlier step failed, or no journey covers it",
  };
};

export const buildReport = (input: ReportInput) => {
  const { feature, driven, journeys, runnerPassed, context } = input;
  const outcomes = viewportNames.flatMap((viewport) =>
    feature.checks.map((check) => getOutcome(check, viewport, input)),
  );
  const mappedIds = new Set(feature.checks.map(({ id }) => id));
  const drivenJourneys = journeys.filter(({ viewport }) =>
    driven.includes(viewport),
  );
  const problems = drivenJourneys.flatMap((journey) => {
    const name = `${journey.viewport}, ${journey.journey}`;
    return [
      // A failed check already carries this error in its own row.
      ...(!journey.passed && journey.checks.every((check) => check.passed)
        ? [`${name}: ${journey.error ?? "failed outside a check"}`]
        : []),
      ...journey.checks
        .filter(({ id }) => !mappedIds.has(id))
        .map(({ id }) => `${name}: \`${id}\` is not in the feature map`),
    ];
  });
  const seenIn = new Map<string, Set<ViewportName>>();
  for (const { viewport, runtimeErrors } of drivenJourneys) {
    for (const error of runtimeErrors) {
      seenIn.set(error, (seenIn.get(error) ?? new Set()).add(viewport));
    }
  }
  const refusals = [
    ...new Set(
      drivenJourneys.flatMap((journey) =>
        journey.refusals.map((refusal) => `(${journey.viewport}) ${refusal}`),
      ),
    ),
  ];
  const allErrors = [...seenIn].map(([error, seen]) => ({
    text: `(${[...seen].join(", ")}) ${error}`,
    known: findKnownError(error),
  }));
  const runtimeErrors = allErrors
    .filter(({ known }) => !known)
    .map(({ text }) => text);
  const knownErrors = allErrors
    .filter(({ known }) => known)
    .map(({ text, known }) => `${known?.reason} ${text}`);
  const withStatus = (status: CheckOutcome["status"]) =>
    outcomes.filter((outcome) => outcome.status === status);
  const failed = withStatus("failed");
  const notVerified = withStatus("not verified");
  if (
    !runnerPassed &&
    failed.length === 0 &&
    problems.length === 0 &&
    runtimeErrors.length === 0
  ) {
    problems.push("Playwright failed without recording a journey failure");
  }

  const result =
    failed.length > 0 || problems.length > 0 || runtimeErrors.length > 0
      ? ("FAILED" as const)
      : notVerified.length > 0
        ? ("INCOMPLETE" as const)
        : ("VERIFIED" as const);

  const list = (lines: string[]) =>
    lines.length > 0 ? lines.map((line) => `- ${line}`) : ["None."];
  const describe = ({ id, description, viewport, detail }: CheckOutcome) =>
    `\`${id}\` (${viewport}) ${description}${detail ? `\n  - ${detail.trim().split("\n").join("\n    ")}` : ""}`;
  // Each screenshot has an ARIA snapshot beside it with the same name.
  const withEvidence = (outcome: CheckOutcome) => {
    const links = outcome.evidence
      .filter((file) => file.endsWith(".png"))
      .map((file) => `[${file}](${file})`);
    return [
      describe(outcome),
      ...(links.length > 0 ? [`  - ${links.join(", ")}`] : []),
    ].join("\n");
  };

  const markdown = [
    `# ${feature.title}: ${result}`,
    "",
    ...Object.entries(context).map(([label, value]) => `- ${label}: ${value}`),
    "",
    "## Verified",
    "",
    ...list(withStatus("verified").map(withEvidence)),
    "",
    "## Failed",
    "",
    ...list([...failed.map(withEvidence), ...problems]),
    "",
    "## Not verified",
    "",
    ...list(notVerified.map(describe)),
    "",
    "## Console and network errors",
    "",
    ...list(runtimeErrors),
    "",
    ...(refusals.length > 0
      ? ["## Refused as expected", "", ...list(refusals), ""]
      : []),
    ...(knownErrors.length > 0
      ? ["## Known console errors", "", ...list(knownErrors), ""]
      : []),
  ].join("\n");

  return {
    result,
    outcomes,
    problems,
    runtimeErrors,
    knownErrors,
    markdown,
  };
};
