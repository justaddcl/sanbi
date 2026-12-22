import { type Page } from "@playwright/test";
import { createTRPCClient, httpLink } from "@trpc/client";
import SuperJSON from "superjson";

import type { AppRouter } from "@server/api/root";

import { expect } from "./proof";

/**
 * Calls the API as the signed-in user, for requests that no screen would send.
 * It shares the page's cookies, so open a page first.
 */
export const createApi = (page: Page) =>
  createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: new URL("/api/trpc", page.url()).href,
        transformer: SuperJSON,
        fetch: async (url, options) => {
          const response = await page.request.fetch(
            url instanceof Request ? url.url : url.toString(),
            {
              method: options?.method,
              headers: options?.headers as Record<string, string>,
              data: options?.body as string | undefined,
            },
          );
          return new Response(new Uint8Array(await response.body()), {
            status: response.status(),
            headers: response.headers(),
          });
        },
      }),
    ],
  });

export type Api = ReturnType<typeof createApi>;

export type RefusedRequest = {
  name: string;
  send: () => Promise<unknown>;
  code: string;
  message?: string;
};

/**
 * Fails unless the API refused every request for the expected reason. It sends
 * them all before it fails, so that the report names each one that got through.
 */
export const expectRefused = async (requests: RefusedRequest[]) => {
  const unexpected: string[] = [];
  for (const { name, send, code, message } of requests) {
    const outcome = await send().then(
      () => ({ code: "ACCEPTED", message: undefined }),
      (error: { message?: string; data?: { code?: string } }) => ({
        code: error.data?.code ?? "NO RESPONSE",
        message: error.message,
      }),
    );
    if (
      outcome.code !== code ||
      (message !== undefined && outcome.message !== message)
    ) {
      unexpected.push(`${name}: ${outcome.code}`);
    }
  }
  expect(unexpected, "requests that were not refused as expected").toEqual([]);
};
