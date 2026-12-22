import { TRPCError } from "@trpc/server";
import { and, asc, eq, gt, gte, inArray, lte, or, sql } from "drizzle-orm";

import { pluralize } from "@lib/string";
import { type NewSet } from "@lib/types";
import {
  archiveSetSchema,
  deleteSetSchema,
  duplicateSetSchema,
  getInfiniteSetsSchema,
  getSetSchema,
  insertSetSchema,
  unarchiveSetSchema,
  updateSetDetailsSchema,
  updateSetNotesSchema,
} from "@lib/types/zod";
import {
  adminProcedure,
  createTRPCRouter,
  organizationProcedure,
} from "@server/api/trpc";
import {
  eventTypes,
  sets,
  setSections,
  setSectionSongs,
} from "@server/db/schema";

type WhereClause = ReturnType<typeof eq> | ReturnType<typeof and>;
const DATE_LOCALE = "en-CA";

type UserLogData = {
  id: string;
  membership: {
    organizationId: string;
    permissionType?: string | null;
    organization?: {
      slug?: string | null;
    } | null;
  };
};

type SetLogData = {
  id: string;
  organizationId: string;
  date: string;
  isArchived: boolean;
  eventType?: {
    name?: string | null;
  } | null;
  sections?: Array<{
    songs?: unknown[] | null;
  }> | null;
};

const getUserLogSummary = (user: UserLogData) => ({
  userId: user.id,
  organizationId: user.membership.organizationId,
  permissionType: user.membership.permissionType,
  organizationSlug: user.membership.organization?.slug,
});

const getSetLogSummary = (setData: SetLogData | null | undefined) => {
  if (!setData) {
    return {
      setFound: false,
    };
  }

  const sectionCount = setData.sections?.length ?? 0;
  const songCount =
    setData.sections?.reduce(
      (count, section) => count + (section.songs?.length ?? 0),
      0,
    ) ?? 0;

  return {
    setFound: true,
    setId: setData.id,
    organizationId: setData.organizationId,
    date: setData.date,
    eventType: setData.eventType?.name,
    sectionCount,
    songCount,
    isArchived: setData.isArchived,
  };
};

export const setRouter = createTRPCRouter({
  // Queries
  get: organizationProcedure
    .input(getSetSchema)
    .query(async ({ ctx, input }) => {
      const { user } = ctx;
      ctx.logger.info(getUserLogSummary(user), "Resolved authenticated user");

      const { setId } = input;
      ctx.logger.info({ setId }, "Loading set");

      const setData = await ctx.db.query.sets.findFirst({
        where: eq(sets.id, setId),
        with: {
          eventType: true,
          sections: {
            orderBy: (sections, { asc }) => [asc(sections.position)],
            with: {
              type: true,
              songs: {
                orderBy: (songs, { asc }) => [asc(songs.position)],
                with: {
                  // TODO: see if we can return the notes value with the unescaped HTML
                  song: true,
                },
              },
            },
          },
        },
      });

      ctx.logger.info(getSetLogSummary(setData), "Loaded set");

      if (user.membership.organizationId !== setData?.organizationId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Organization ID does not match authenticated user's team ID`,
        });
      }

      // TODO: calculate song count here instead of front-end?

      return setData;
    }),

  getOrganizationSets: organizationProcedure.query(async ({ ctx, input }) => {
    const organizationSets = await ctx.db.query.sets.findMany({
      where: eq(sets.organizationId, input.organizationId),
      with: {
        sections: {
          orderBy: (sections, { asc }) => [asc(sections.position)],
          with: {
            songs: {
              orderBy: (songs, { asc }) => [asc(songs.position)],
              with: {
                song: true,
              },
            },
            type: true,
          },
        },
        eventType: true,
      },
      orderBy: (sets, { desc }) => [desc(sets.date)],
    });

    ctx.logger.info(
      {
        input,
        setCount: organizationSets.length,
        userId: ctx.user.id,
      },
      `${organizationSets.length} ${pluralize(organizationSets.length, { singular: "set", plural: "sets" })} found for organization`,
    );

    return organizationSets;
  }),

  getUpcoming: organizationProcedure.query(async ({ ctx, input }) => {
    const { organizationId } = ctx.user.membership;
    ctx.logger.info(
      `attempting to get the upcoming sets for ${organizationId}`,
    );

    const upcomingSetsSubquery = ctx.db.$with("next_sets").as(
      ctx.db
        .selectDistinctOn([sets.eventTypeId], {
          eventTypeId: sets.eventTypeId,
          setId: sets.id,
          setDate: sets.date,
        })
        .from(sets)
        .where(
          and(
            eq(sets.organizationId, input.organizationId),
            gte(sets.date, new Date().toLocaleDateString("en-CA")), // en-CA is a locale that uses the 'YYYY-MM-DD' format
          ),
        )
        .orderBy(sets.eventTypeId, sets.date),
    );

    // 2) Consume the CTE: join to get names, count songs, group & order
    const upcomingSets = await ctx.db
      .with(upcomingSetsSubquery)
      .select({
        eventTypeId: upcomingSetsSubquery.eventTypeId,
        setId: upcomingSetsSubquery.setId,
        setDate: upcomingSetsSubquery.setDate,
        eventType: eventTypes.name,
        songCount: sql<number>`COUNT(${setSectionSongs.id})`
          .mapWith(Number)
          .as("songCount"),
        favoritedAt: eventTypes.favoritedAt,
      })
      .from(upcomingSetsSubquery)
      .innerJoin(
        eventTypes,
        eq(eventTypes.id, upcomingSetsSubquery.eventTypeId),
      )
      .leftJoin(setSections, eq(setSections.setId, upcomingSetsSubquery.setId))
      .leftJoin(
        setSectionSongs,
        eq(setSectionSongs.setSectionId, setSections.id),
      )
      .groupBy(
        upcomingSetsSubquery.eventTypeId,
        upcomingSetsSubquery.setId,
        upcomingSetsSubquery.setDate,
        eventTypes.name,
        eventTypes.favoritedAt,
      )
      .orderBy(upcomingSetsSubquery.setDate, eventTypes.name);

    ctx.logger.info(
      {
        queryInput: input,
        organizationId: input.organizationId,
        upcomingSetCount: upcomingSets.length,
        eventTypeCount: new Set(
          upcomingSets.map((upcomingSet) => upcomingSet.eventTypeId),
        ).size,
        setIds: upcomingSets.map((upcomingSet) => upcomingSet.setId),
      },
      `${upcomingSets.length} upcoming ${pluralize(upcomingSets.length, { singular: "set", plural: "sets" })} found for organization`,
    );

    return upcomingSets;
  }),

  getInfinite: organizationProcedure
    .input(getInfiniteSetsSchema)
    .query(async ({ ctx, input }) => {
      ctx.logger.info(
        `attempting to query sets for organization ${input.organizationId}`,
        { queryInput: input },
      );

      const limit = input.limit ?? 10;

      const validEventTypesIds = input.eventTypeFilters
        ? (
            await ctx.db
              .select({ id: eventTypes.id })
              .from(eventTypes)
              .where(
                and(
                  inArray(eventTypes.id, input.eventTypeFilters),
                  eq(eventTypes.organizationId, input.organizationId),
                ),
              )
          ).map((row) => row.id)
        : [];

      const buildWhereClauses = () => {
        const clauses: WhereClause[] = [];

        // always filter by org
        clauses.push(eq(sets.organizationId, input.organizationId));

        // 1) cursor paging
        if (input.cursor) {
          clauses.push(
            or(
              gt(
                sets.date,
                new Date(input.cursor.date).toLocaleDateString(DATE_LOCALE),
              ),
              and(
                eq(
                  sets.date,
                  new Date(input.cursor.date).toLocaleDateString(DATE_LOCALE),
                ),
                gt(sets.id, input.cursor.id),
              ),
            ),
          );
        }

        // 2) eventType filter
        if (validEventTypesIds.length > 0) {
          clauses.push(inArray(sets.eventTypeId, validEventTypesIds));
        }

        // 3) date‐range filters
        if (input.dateRange) {
          // determine if should match exact date if only one date is given
          if (!input.dateRange.to) {
            clauses.push(
              eq(
                sets.date,
                new Date(input.dateRange.from).toLocaleDateString(DATE_LOCALE),
              ),
            );
          } else {
            // or use a date range
            clauses.push(
              gte(
                sets.date,
                new Date(input.dateRange.from).toLocaleDateString(DATE_LOCALE),
              ),
            );
          }

          if (input.dateRange.to) {
            clauses.push(
              lte(
                sets.date,
                new Date(input.dateRange.to).toLocaleDateString(DATE_LOCALE),
              ),
            );
          }
        } else {
          // 4) default “upcoming” filter when no dateRange is provided
          //    (using en-CA ensures YYYY-MM-DD format)
          const today = new Date().toLocaleDateString(DATE_LOCALE);
          clauses.push(
            gte(sets.date, new Date(today).toLocaleDateString(DATE_LOCALE)),
          );
        }

        return clauses;
      };

      const whereClauses = buildWhereClauses();

      const setsResults = await ctx.db
        .select({
          id: sets.id,
          date: sets.date,
          eventTypeId: sets.eventTypeId,
          eventType: eventTypes.name,
          songCount: sql<number>`COUNT(${setSectionSongs.songId})`
            .mapWith(Number)
            .as("songCount"),
        })
        .from(sets)
        .leftJoin(eventTypes, eq(eventTypes.id, sets.eventTypeId))
        .leftJoin(setSections, eq(setSections.setId, sets.id))
        .leftJoin(
          setSectionSongs,
          eq(setSectionSongs.setSectionId, setSections.id),
        )
        .where(and(...whereClauses))
        .groupBy(sets.id, sets.date, sets.eventTypeId, eventTypes.name)
        .orderBy(asc(sets.date), asc(sets.eventTypeId))
        .limit(limit + 1);

      const setItems = setsResults.slice(0, limit);
      const setItemForCursor = setsResults.at(limit);
      const nextCursor = setItemForCursor
        ? { date: setItemForCursor.date, id: setItemForCursor.id }
        : undefined;

      ctx.logger.info(
        {
          queryInput: input,
          returnedSetCount: setItems.length,
          fetchedSetCount: setsResults.length,
          limit,
          hasNextPage: Boolean(nextCursor),
          nextCursor,
          setIds: setItems.map((setItem) => setItem.id),
        },
        `${setItems.length} ${pluralize(setItems.length, { singular: "set", plural: "sets" })} returned for paginated set query`,
      );

      return {
        sets: setItems,
        nextCursor,
      };
    }),

  // Mutations
  create: organizationProcedure
    .input(insertSetSchema)
    .mutation(async ({ ctx, input }) => {
      const { user } = ctx;
      ctx.logger.info(getUserLogSummary(user), "Resolved authenticated user");

      const { date, eventTypeId, notes, organizationId, isArchived } = input;

      if (organizationId !== user.membership.organizationId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Organization ID does not match authenticated user's team ID`,
        });
      }

      const eventType = await ctx.db.query.eventTypes.findFirst({
        where: eq(eventTypes.id, input.eventTypeId),
      });

      if (!eventType) {
        ctx.logger.error(`could not find event type ${input.eventTypeId}`, {
          mutationInput: input,
        });

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Could not find event type",
        });
      }

      if (eventType.organizationId !== input.organizationId) {
        ctx.logger.error(
          `user ${ctx.user.id} is not authorized to use event type ${input.eventTypeId}`,
          { mutationInput: input },
        );

        throw new TRPCError({
          code: "FORBIDDEN",
          message: "User is not authorized to use event type",
        });
      }

      const newSet: NewSet = {
        date,
        eventTypeId,
        organizationId,
        notes,
        isArchived,
      };

      ctx.logger.info(
        {
          organizationId,
          eventTypeId,
          date,
          isArchived,
          hasNotes: Boolean(notes),
        },
        "Creating set",
      );

      const createdSets = await ctx.db
        .insert(sets)
        .values(newSet)
        .onConflictDoNothing()
        .returning();

      const [createdSet] = createdSets;
      ctx.logger.info(
        {
          setId: createdSet?.id,
          organizationId,
          eventTypeId,
          date,
          createdSetCount: createdSets.length,
        },
        createdSet ? "Created set" : "Set create returned no rows",
      );

      return createdSets;
    }),

  archive: adminProcedure
    .input(archiveSetSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to archive set ${input.setId}`);

      const [archivedSet] = await ctx.db
        .update(sets)
        .set({ isArchived: true })
        .where(
          and(
            eq(sets.id, input.setId),
            eq(sets.organizationId, ctx.user.membership.organizationId),
          ),
        )
        .returning();

      if (archivedSet) {
        ctx.logger.info(`Set ID ${archivedSet.id} has been archived`);
      } else {
        ctx.logger.error(`Set ID ${input.setId} could not be archived`);

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Could not find set",
        });
      }
    }),

  unarchive: adminProcedure
    .input(unarchiveSetSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to to unarchive set ${input.setId}`);

      const [unarchivedSet] = await ctx.db
        .update(sets)
        .set({ isArchived: false })
        .where(
          and(
            eq(sets.id, input.setId),
            eq(sets.organizationId, ctx.user.membership.organizationId),
          ),
        )
        .returning();

      if (unarchivedSet) {
        ctx.logger.info(`Set ID ${unarchivedSet.id} has been unarchived`);
      } else {
        ctx.logger.error(`Set ID ${input.setId} could not be unarchived`);

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Could not find set",
        });
      }
    }),

  delete: adminProcedure
    .input(deleteSetSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to delete set ${input.setId}`);

      const [deletedSet] = await ctx.db
        .delete(sets)
        .where(
          and(
            eq(sets.id, input.setId),
            eq(sets.organizationId, ctx.user.membership.organizationId),
          ),
        )
        .returning();

      if (deletedSet) {
        ctx.logger.info(`Set ID ${deletedSet.id} was successfully deleted`);
        return deletedSet;
      } else {
        ctx.logger.error(`Set ID ${input.setId} could not be deleted`);

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Could not find set",
        });
      }
    }),

  updateDetails: organizationProcedure
    .input(updateSetDetailsSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to updates details for set ${input.setId}`, {
        ...input,
      });

      const { setId, date, eventTypeId } = input;

      return await ctx.db.transaction(async (updateTransaction) => {
        const setToUpdate = await updateTransaction.query.sets.findFirst({
          where: eq(sets.id, setId),
        });

        if (!setToUpdate) {
          ctx.logger.error(`could not find set ${setId}`);

          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Could not find set",
          });
        }

        if (setToUpdate.organizationId !== ctx.user.membership.organizationId) {
          ctx.logger.error(
            `User ${ctx.user.id} not authorized to update set ${setId}`,
          );

          throw new TRPCError({
            code: "FORBIDDEN",
            message: "User is not authorized to update this set",
          });
        }

        const updatedEventType =
          await updateTransaction.query.eventTypes.findFirst({
            where: eq(eventTypes.id, eventTypeId),
          });

        if (!updatedEventType) {
          ctx.logger.error(`could not find event type ${eventTypeId}`);

          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Could not find event type",
          });
        }

        if (
          updatedEventType.organizationId !== ctx.user.membership.organizationId
        ) {
          ctx.logger.error(
            `User ${ctx.user.id} not authorized to use an event type from a different organization`,
            {
              eventTypeId: updatedEventType.id,
              eventOrganizationId: updatedEventType.organizationId,
            },
          );

          throw new TRPCError({
            code: "FORBIDDEN",
            message: "User is not authorized to use event type",
          });
        }

        await updateTransaction
          .update(sets)
          .set({
            date,
            eventTypeId,
          })
          .where(eq(sets.id, setId));

        ctx.logger.info(`Successfully updated set ${setId}'s details:`, {
          date,
          eventTypeId,
        });

        return {
          success: true,
          date,
          eventTypeId,
        };
      });
    }),

  updateNotes: organizationProcedure
    .input(updateSetNotesSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to updates notes for set ${input.setId}`, {
        ...input,
      });

      const setToUpdate = await ctx.db.query.sets.findFirst({
        where: eq(sets.id, input.setId),
      });

      if (!setToUpdate) {
        ctx.logger.error(`could not find set ${input.setId}`);

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Could not find set",
        });
      }

      if (ctx.user.membership.organizationId !== setToUpdate.organizationId) {
        ctx.logger.error(
          `User ${ctx.user.id} not authorized to update set ${setToUpdate.id}`,
        );

        throw new TRPCError({
          code: "FORBIDDEN",
          message: "User not authorized to update set",
        });
      }

      await ctx.db
        .update(sets)
        .set({ notes: input.notes === "" ? null : input.notes })
        .where(eq(sets.id, setToUpdate.id));

      ctx.logger.info(`set notes updated for ${input.setId}`, {
        notes: input.notes,
      });
    }),

  duplicate: organizationProcedure
    .input(duplicateSetSchema)
    .mutation(async ({ ctx, input }) => {
      ctx.logger.info(`attempting to duplicate set ${input.setToDuplicateId}`, {
        ...input,
      });

      return await ctx.db.transaction(async (duplicateTransaction) => {
        const setToDuplicate = await duplicateTransaction.query.sets.findFirst({
          where: eq(sets.id, input.setToDuplicateId),
        });

        if (!setToDuplicate) {
          ctx.logger.error(
            `could not find target set ${input.setToDuplicateId}`,
          );

          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Could not find set to duplicate",
          });
        }

        if (
          setToDuplicate.organizationId !== ctx.user.membership.organizationId
        ) {
          ctx.logger.error(
            `User ${ctx.user.id} not authorized to duplicate set ${input.setToDuplicateId}`,
          );

          throw new TRPCError({
            code: "FORBIDDEN",
            message: "User not authorized to duplicate set",
          });
        }

        const eventType = await duplicateTransaction.query.eventTypes.findFirst(
          { where: eq(eventTypes.id, input.eventTypeId) },
        );

        if (!eventType) {
          ctx.logger.error(`could not find event type ${input.eventTypeId}`);

          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Could not find event type",
          });
        }

        if (eventType.organizationId !== ctx.user.membership.organizationId) {
          ctx.logger.error(
            `User ${ctx.user.id} not authorized to use event type ${input.eventTypeId}`,
          );

          throw new TRPCError({
            code: "FORBIDDEN",
            message: "User not authorized to use event type",
          });
        }

        const newSetValues: NewSet = {
          date: input.date,
          eventTypeId: input.eventTypeId,
          organizationId: setToDuplicate.organizationId,
          notes: input.notes,
          isArchived: false,
        };

        const [newSet] = await duplicateTransaction
          .insert(sets)
          .values(newSetValues)
          .returning();

        if (!newSet) {
          ctx.logger.error(`Could not create new set with inputs:`, {
            ...input,
          });

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Could not create new set",
          });
        }

        const originalSetSections =
          await duplicateTransaction.query.setSections.findMany({
            where: eq(setSections.setId, setToDuplicate.id),
          });

        if (!originalSetSections || originalSetSections.length === 0) {
          return {
            success: true,
            newSet,
          };
        }

        const duplicatedSectionValues = originalSetSections.map((section) => ({
          setId: newSet.id,
          position: section.position,
          sectionTypeId: section.sectionTypeId,
          organizationId: section.organizationId,
        }));

        const newSetSections = await duplicateTransaction
          .insert(setSections)
          .values(duplicatedSectionValues)
          .returning();

        if (!newSetSections) {
          ctx.logger.error(
            `Could not duplicate set sections from set ${input.setToDuplicateId}:`,
            { ...duplicatedSectionValues },
          );

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Could not duplicate the set sections from the target set",
          });
        }

        if (newSetSections.length !== originalSetSections.length) {
          ctx.logger.error(
            `Mismatch between original and new set sections count:`,
            {
              originalSetSectionsCount: originalSetSections.length,
              newSetSectionsCount: newSetSections.length,
              originalSetSections,
              newSetSections,
            },
          );

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Could not duplicate all the set sections from the target set",
          });
        }

        /**
         * Build a mapping from original section id to new section id to know which set section to add the
         * duplicated set section songs to in the next step.
         */
        const sectionIdMapping = new Map<string, string>();
        for (let i = 0; i < originalSetSections.length; i++) {
          const originalSection = originalSetSections[i];
          const newSection = newSetSections[i];
          if (!originalSection || !newSection) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: `Undefined section encountered at index ${i}.`,
            });
          }
          sectionIdMapping.set(originalSection.id, newSection.id);
        }

        const originalSetSectionIds = originalSetSections.map(
          (section) => section.id,
        );
        const originalSetSectionSongs =
          await duplicateTransaction.query.setSectionSongs.findMany({
            where: inArray(setSectionSongs.setSectionId, originalSetSectionIds),
          });

        if (!originalSetSectionSongs) {
          ctx.logger.error(
            `Could not duplicate set section songs from set ${input.setToDuplicateId}:`,
            { originalSetSectionIds },
          );

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Could not duplicate the set section songs from the target set",
          });
        }

        const duplicatedSetSectionSongsValues = originalSetSectionSongs.map(
          (song) => ({
            songId: song.songId,
            key: song.key,
            position: song.position,
            notes: song.notes,
            setSectionId: sectionIdMapping.get(song.setSectionId)!,
            organizationId: song.organizationId,
          }),
        );

        if (
          !duplicatedSetSectionSongsValues ||
          duplicatedSetSectionSongsValues.length === 0
        ) {
          return {
            success: true,
            newSet,
            newSetSections,
          };
        }

        const newSetSectionSongs = await duplicateTransaction
          .insert(setSectionSongs)
          .values(duplicatedSetSectionSongsValues)
          .returning();

        if (newSetSectionSongs.length !== originalSetSectionSongs.length) {
          ctx.logger.error(
            `Mismatch between original and new set section songs count:`,
            {
              originalSetSectionSongsCount: originalSetSectionSongs.length,
              newSetSectionSongsCount: newSetSectionSongs.length,
              originalSetSectionSongs,
              newSetSectionSongs,
            },
          );

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Could not duplicate all the set section songs from the target set",
          });
        }

        ctx.logger.info(
          `Successfully duplicated set ${input.setToDuplicateId}:`,
          {
            newSet,
            newSetSections,
            newSetSectionSongs,
          },
        );

        return {
          success: true,
          newSet,
          newSetSections,
          newSetSectionSongs,
        };
      });
    }),
});
