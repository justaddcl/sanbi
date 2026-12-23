import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import * as z from "zod";

import { authedProcedure, createTRPCRouter } from "@server/api/trpc";
import { organizationMemberships } from "@server/db/schema";

export const organizationMembershipsRouter = createTRPCRouter({
  isMemberOfOrganization: authedProcedure
    .input(
      z.object({
        organizationId: z.uuid(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const membership = await ctx.db.query.organizationMemberships.findFirst({
        where: and(
          eq(organizationMemberships.organizationId, input.organizationId),
          eq(organizationMemberships.userId, ctx.auth.userId),
        ),
        with: {
          organization: true,
        },
      });

      return !!membership;
    }),
  forUser: authedProcedure
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      if (input.userId !== ctx.auth.userId) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      ctx.logger.info(`Fetching memberships for ${input.userId}`);
      return await ctx.db.query.organizationMemberships.findFirst({
        where: eq(organizationMemberships.userId, input.userId),
        with: {
          organization: true,
        },
      });
    }),
});
