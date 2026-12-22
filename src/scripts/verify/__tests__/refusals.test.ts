import { isRefusalError } from "../refusals";

const refusal = { procedure: "set.archive", status: 403 };
const getUrl = (procedure: string) =>
  `http://localhost:3000/api/trpc/${procedure}`;
const failedToLoad =
  "console: Failed to load resource: the server responded with a status of 403 (Forbidden)";
const getLog = (procedure: string) =>
  `console: %c << mutation #4 %c${procedure}%c %O color: white; {result: TRPCClientError: FORBIDDEN}`;

it.each([
  ["the response", `network: POST ${getUrl("set.archive")} returned 403`],
  [
    "a query's response",
    `network: GET ${getUrl("set.archive")}?[redacted] returned 403`,
  ],
  ["the console's copy", failedToLoad, getUrl("set.archive")],
  ["the API client's log", getLog("set.archive")],
])("accepts %s", (_name, error, url = undefined) => {
  expect(isRefusalError(refusal, error, url)).toBe(true);
});

it.each([
  ["another status", `network: POST ${getUrl("set.archive")} returned 500`],
  [
    "another procedure",
    `network: POST ${getUrl("set.archiveAll")} returned 403`,
  ],
  ["another page's resource", failedToLoad, getUrl("set.delete")],
  ["a resource without an address", failedToLoad],
  ["another procedure's log", getLog("set.delete")],
  ["an unrelated error", "console: set.archive broke"],
  ["an uncaught error", "uncaught: TRPCClientError: FORBIDDEN"],
])("rejects %s", (_name, error, url = undefined) => {
  expect(isRefusalError(refusal, error, url)).toBe(false);
});
