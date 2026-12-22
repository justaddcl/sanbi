import {
  buildReport,
  type JourneyResult,
  parseFeatureMap,
  redact,
  viewportNames,
} from "../report";

const feature = parseFeatureMap(
  "example",
  [
    "# Example",
    "",
    "## Sub-features",
    "",
    "- `first` does one thing.",
    "- `second` does another.",
    "",
    "## How to get to it (user POV)",
    "",
    "- `not-a-check` is outside the list.",
    "",
  ].join("\n"),
);

const createJourney = (
  overrides: Partial<JourneyResult> = {},
): JourneyResult => ({
  viewport: "desktop",
  journey: "example journey",
  passed: true,
  checks: feature.checks.map(({ id }) => ({
    id,
    passed: true,
    evidence: [`${id}.png`, `${id}.aria.txt`],
  })),
  runtimeErrors: [],
  ...overrides,
});

const createReport = (
  overrides: Partial<Parameters<typeof buildReport>[0]> = {},
) =>
  buildReport({
    feature,
    driven: viewportNames,
    journeys: viewportNames.map((viewport) => createJourney({ viewport })),
    runnerPassed: true,
    context: {},
    ...overrides,
  });

const getStatuses = ({ outcomes }: ReturnType<typeof buildReport>) =>
  outcomes.map(({ id, viewport, status }) => [viewport, id, status]);

it("reads only the checks listed under Sub-features", () => {
  expect(feature.checks.map(({ id }) => id)).toEqual(["first", "second"]);
});

it("is verified when every check passed at every size", () => {
  expect(createReport().result).toBe("VERIFIED");
});

it("separates a failed check from the ones it kept from running", () => {
  const error = "The song did not appear";
  const report = createReport({
    journeys: [
      createJourney({
        passed: false,
        error,
        checks: [{ id: "first", passed: false, evidence: [] }],
      }),
      createJourney({ viewport: "mobile" }),
    ],
    runnerPassed: false,
  });

  expect(report.result).toBe("FAILED");
  expect(getStatuses(report)).toEqual([
    ["desktop", "first", "failed"],
    ["desktop", "second", "not verified"],
    ["mobile", "first", "verified"],
    ["mobile", "second", "verified"],
  ]);
  expect(report.outcomes[0]?.detail).toBe(error);
});

it("is incomplete when a size was not driven", () => {
  const report = createReport({
    driven: ["desktop"],
    journeys: [createJourney()],
  });

  expect(report.result).toBe("INCOMPLETE");
  expect(getStatuses(report).slice(2)).toEqual([
    ["mobile", "first", "not verified"],
    ["mobile", "second", "not verified"],
  ]);
});

it.each([
  ["a new console error", { runtimeErrors: ["console: Something broke"] }],
  ["a failure outside a check", { passed: false, error: "Setup failed" }],
  [
    "a check that is not in the map",
    {
      checks: [
        ...createJourney().checks,
        { id: "unmapped", passed: true, evidence: [] },
      ],
    },
  ],
])("fails on %s even when the mapped checks passed", (_name, overrides) => {
  const report = createReport({
    journeys: [createJourney(overrides), createJourney({ viewport: "mobile" })],
  });

  expect(report.result).toBe("FAILED");
});

it("does not credit a check that saved no evidence", () => {
  const [first, ...others] = createJourney().checks;
  const report = createReport({
    journeys: [
      createJourney({ checks: [{ ...first!, evidence: [] }, ...others] }),
      createJourney({ viewport: "mobile" }),
    ],
  });

  expect(report.result).toBe("INCOMPLETE");
  expect(getStatuses(report)[0]).toEqual(["desktop", "first", "not verified"]);
});

it("fails when Playwright failed without recording why", () => {
  expect(createReport({ runnerPassed: false }).result).toBe("FAILED");
});

it("reports a known console error without failing", () => {
  const report = createReport({
    journeys: viewportNames.map((viewport) =>
      createJourney({
        viewport,
        runtimeErrors: [
          'console: Query data cannot be undefined. Affected query key: [["song","getLastPlayInstance"]]',
        ],
      }),
    ),
  });

  expect(report.result).toBe("VERIFIED");
  expect(report.knownErrors).toHaveLength(1);
});

it("excuses a missing dialog title only in the feature known to log it", () => {
  const journeys = viewportNames.map((viewport) =>
    createJourney({
      viewport,
      runtimeErrors: [
        "console: `DialogContent` requires a `DialogTitle` for the component",
      ],
    }),
  );
  const known = { ...feature, slug: "add-song-to-set" };

  expect(createReport({ feature: known, journeys }).result).toBe("VERIFIED");
  expect(createReport({ journeys }).result).toBe("FAILED");
});

it("redacts credentials, query strings and account details", () => {
  const email = "person@example.com";
  const secrets = [
    "eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl",
    "sk_test_abc123",
    "__clerk_handshake=token",
    "user:password",
    email,
  ];
  const redacted = redact(
    `${secrets[0]} ${secrets[1]} http://localhost:3000/a?${secrets[2]} postgresql://${secrets[3]}@localhost/db ${email}`,
    [email],
  );

  for (const secret of secrets) {
    expect(redacted).not.toContain(secret);
  }
  expect(redacted).toContain("http://localhost:3000/a");
});
