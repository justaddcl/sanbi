/** A request that a journey expects the API to refuse. */
export type Refusal = {
  /** Router and procedure, such as `set.archive`. */
  procedure: string;
  /** HTTP status, such as 403. */
  status: number;
};

/**
 * True only for the three errors a browser reports when the API refuses this
 * procedure with this status: the response, the console's copy of it, and the
 * API client's own log. Any other error still fails the check.
 */
export const isRefusalError = (
  { procedure, status }: Refusal,
  error: string,
  url = "",
) => {
  const path = `/api/trpc/${procedure}`;
  const [, requestUrl, responseStatus] =
    /^network: (?:GET|POST) (\S+) returned (\d+)$/.exec(error) ?? [];
  if (requestUrl) {
    return (
      URL.parse(requestUrl)?.pathname === path &&
      responseStatus === String(status)
    );
  }
  if (
    error.startsWith(
      `console: Failed to load resource: the server responded with a status of ${status} `,
    )
  ) {
    return URL.parse(url)?.pathname === path;
  }
  const [, loggedProcedure] =
    /^console: %c << (?:query|mutation) #\d+ %c([\w.]+)%c .*TRPCClientError/.exec(
      error,
    ) ?? [];
  return loggedProcedure === procedure;
};
