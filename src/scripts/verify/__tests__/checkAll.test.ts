/** @jest-environment node */
import {
  checkEachFeature,
  formatSummary,
  listFeatureSlugs,
  selectShard,
} from "../checkAll";

const signal = new AbortController().signal;

describe("listFeatureSlugs", () => {
  it("lists every feature map but the index", () => {
    expect(
      listFeatureSlugs(["second.md", "README.md", "first.md", "notes.txt"]),
    ).toEqual(["first", "second"]);
  });
});

describe("selectShard", () => {
  const weights = { large: 20, medium: 9, small: 5, tiny: 4, broken: 1 };
  const all = Object.keys(weights).sort();

  it("checks everything outside a parallel job", () => {
    expect(selectShard(weights, {})).toEqual(all);
  });

  it("gives each feature to one container, balanced by weight", () => {
    const shards = ["0", "1"].map((index) =>
      selectShard(weights, {
        CIRCLE_NODE_INDEX: index,
        CIRCLE_NODE_TOTAL: "2",
      }),
    );

    expect(shards).toEqual([["large"], ["broken", "medium", "small", "tiny"]]);
    expect(shards.flat().sort()).toEqual(all);
  });

  it("rejects a container number that does not exist", () => {
    expect(() =>
      selectShard(weights, {
        CIRCLE_NODE_INDEX: "2",
        CIRCLE_NODE_TOTAL: "2",
      }),
    ).toThrow();
  });
});

describe("checkEachFeature", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("keeps checking after a feature fails or cannot be checked", async () => {
    const outcomes = await checkEachFeature(
      ["broken", "unmapped", "partial", "working"],
      async (feature) => {
        if (feature === "unmapped") {
          throw new Error("No journey.");
        }
        return feature === "broken"
          ? "FAILED"
          : feature === "partial"
            ? "INCOMPLETE"
            : "VERIFIED";
      },
      signal,
    );

    expect(outcomes).toMatchObject([
      { feature: "broken", result: "FAILED" },
      { feature: "unmapped", result: "FAILED", note: "No journey." },
      { feature: "partial", result: "INCOMPLETE" },
      { feature: "working", result: "VERIFIED" },
    ]);
    expect(formatSummary(outcomes)).toContain("1 of 4 features verified");
  });

  it("stops when the command is interrupted", async () => {
    const interruption = new AbortController();
    const check = jest.fn(async () => {
      interruption.abort();
      throw new Error("Stopped.");
    });

    await expect(
      checkEachFeature(["first", "second"], check, interruption.signal),
    ).rejects.toThrow();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("refuses to pass when there is nothing to check", async () => {
    await expect(checkEachFeature([], jest.fn(), signal)).rejects.toThrow(
      "No mapped features",
    );
  });
});
