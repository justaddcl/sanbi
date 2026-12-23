import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import * as z from "zod";

import {
  authedProcedure,
  createTRPCRouter,
  organizationProcedure,
} from "@server/api/trpc";
import {
  organizationMemberships,
  organizations,
  users,
} from "@server/db/schema";
import { isValidSlug } from "@/lib/string";
import { type NewOrganization } from "@/lib/types";
import { insertOrganizationSchema } from "@/lib/types/zod";

export const organizationRouter = createTRPCRouter({
  organization: organizationProcedure.query(async ({ ctx }) => {
    return ctx.organization;
  }),
  create: authedProcedure
    .input(insertOrganizationSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info("Creating a new organization");

      const { userId } = ctx.auth;

      if (!userId) {
        ctx.logger.info("No user is currently signed in");
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "User must be signed in to create an organization",
        });
      }

      const creator = await ctx.db.query.users.findFirst({
        where: eq(users.id, userId),
      });

      if (!creator) {
        ctx.logger.error(`User ${userId} does not exist`);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "User does not exist",
        });
      }

      if (!isValidSlug(input.slug)) {
        ctx.logger.error(
          `URL slug, ${input.slug}, contains invalid characters`,
        );
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "URL contains invalid characters",
          cause: new z.ZodError([
            {
              code: "custom",
              path: ["slug"],
              message: "URL contains invalid characters",
            },
          ]),
        });
      }

      // FIXME: the lowercasing of organizations.name should happen from the schema if possible
      const matchingOrganizationName =
        await ctx.db.query.organizations.findFirst({
          where: eq(
            sql`lower(${organizations.name})`,
            input.name.toLowerCase(),
          ),
        });

      if (matchingOrganizationName) {
        ctx.logger.error(
          `Organization name, ${input.name}, already in use`,
          matchingOrganizationName,
        );
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Another team is already using this name`,
          // FIXME: will need to migrate to something more like: `cause: { field: "name" }`
          cause: new z.ZodError([
            {
              code: "custom",
              path: ["name"],
              message: "Another team is already using this name",
            },
          ]),
        });
      }

      const matchingOrganizationSlug =
        await ctx.db.query.organizations.findFirst({
          where: eq(
            sql`lower(${organizations.slug})`,
            input.slug.toLowerCase(),
          ),
        });

      if (matchingOrganizationSlug) {
        ctx.logger.error(
          `Organization URL slug, ${input.slug}, already in use`,
          matchingOrganizationSlug,
        );
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Another team is already using this URL`,
          // FIXME: will need to migrate to something more like: `cause: { field: "slug" }`
          cause: new z.ZodError([
            {
              code: "custom",
              path: ["slug"],
              message: "Another team is already using this URL",
            },
          ]),
        });
      }

      const newOrganization: NewOrganization = {
        name: input.name,
        slug: input.slug,
      };

      ctx.logger.info(`New organization`, newOrganization);

      // Together, so that an organization never exists without an owner.
      return ctx.db.transaction(async (createTransaction) => {
        const createdOrganizations = await createTransaction
          .insert(organizations)
          .values(newOrganization)
          .onConflictDoNothing()
          .returning();
        const [createdOrganization] = createdOrganizations;

        if (!createdOrganization) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Another team is already using this name or URL",
          });
        }

        await createTransaction.insert(organizationMemberships).values({
          organizationId: createdOrganization.id,
          userId,
          permissionType: "owner",
        });

        return createdOrganizations;
      });
    }),
});
