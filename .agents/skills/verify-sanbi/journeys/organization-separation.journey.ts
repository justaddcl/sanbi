import {
  e2eData,
  e2eIds,
  e2eOtherOrganization as other,
} from "@testUtils/e2e/fixtures";
import { getUntypedClient } from "@trpc/client";
import { asc, eq } from "drizzle-orm";

import { db } from "@server/db";
import {
  organizationMemberships,
  organizations,
  resources,
  sets,
  setSections,
  setSectionSongs,
  songs,
  songTags,
  tags,
} from "@server/db/schema";

import { type Api, createApi, expectRefused } from "./api";
import { paths, searchFor } from "./app";
import { expect, type Page, test } from "./proof";

const organizationId = e2eIds.organizationId;
const setHeading = "July 04";

const otherPaths = {
  dashboard: `/${other.id}`,
  set: `/${other.id}/sets/${other.set.id}`,
  song: `/${other.id}/songs/${other.songs.first.id}`,
};

/** Everything a set or song in the other organization is made of. */
const readOtherOrganization = async () => ({
  organization: await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, other.id)),
  members: await db
    .select()
    .from(organizationMemberships)
    .where(eq(organizationMemberships.organizationId, other.id)),
  sets: await db
    .select()
    .from(sets)
    .where(eq(sets.organizationId, other.id))
    .orderBy(asc(sets.id)),
  // By set, because a section added by someone else has their organization.
  sections: [
    ...(await db
      .select()
      .from(setSections)
      .where(eq(setSections.setId, other.set.id))
      .orderBy(asc(setSections.id))),
    ...(await db
      .select()
      .from(setSections)
      .where(eq(setSections.setId, other.pastSet.id))),
  ],
  setSongs: await db
    .select({ song: setSectionSongs })
    .from(setSectionSongs)
    .innerJoin(setSections, eq(setSections.id, setSectionSongs.setSectionId))
    .innerJoin(sets, eq(sets.id, setSections.setId))
    .where(eq(sets.organizationId, other.id))
    .orderBy(asc(setSectionSongs.id)),
  songs: await db
    .select()
    .from(songs)
    .where(eq(songs.organizationId, other.id))
    .orderBy(asc(songs.id)),
  resources: await db
    .select()
    .from(resources)
    .where(eq(resources.songId, other.songs.first.id)),
  songTags: await db
    .select()
    .from(songTags)
    .where(eq(songTags.songId, other.songs.first.id)),
  tags: await db.select().from(tags).where(eq(tags.organizationId, other.id)),
});

/** Runs the steps, then proves that the other organization is as it was. */
const expectOtherUnchanged = async (steps: () => Promise<void>) => {
  const before = await readOtherOrganization();
  expect(before.sets).toHaveLength(2);
  expect(before.setSongs).toHaveLength(3);
  await steps();
  expect(await readOtherOrganization()).toEqual(before);
};

const expectNothingOfOther = async (page: Page) => {
  await expect(page.getByText(/Riverside/)).toHaveCount(0);
  await expect(page.getByText(setHeading)).toHaveCount(0);
};

/** Moves the signed-in user, so that the recording can show what is there. */
const joinOtherOrganization = () =>
  db
    .update(organizationMemberships)
    .set({ organizationId: other.id })
    .where(eq(organizationMemberships.organizationId, organizationId));

const showOtherSet = async (page: Page) => {
  await joinOtherOrganization();
  await page.goto(otherPaths.set);
  await expect(page.getByRole("heading", { name: setHeading })).toBeVisible();
  await expect(page.getByText(other.set.notes)).toBeVisible();
  await expect(
    page.getByTestId("set-section-card").getByRole("heading"),
  ).toHaveText([
    other.sectionTypes.opening.name,
    other.sectionTypes.closing.name,
  ]);
  await expect(page.getByTestId("song-content")).toHaveText([
    new RegExp(other.songs.first.name),
    new RegExp(other.songs.second.name),
  ]);
  await expect(page.getByText("set is archived")).toBeHidden();
};

const showOtherSong = async (page: Page) => {
  await joinOtherOrganization();
  await page.goto(otherPaths.song);
  await expect(
    page.getByRole("heading", { name: other.songs.first.name }),
  ).toBeVisible();
  await expect(page.getByText(other.songs.first.notes)).toBeVisible();
  await expect(page.getByText(other.tag.tag)).toBeVisible();
  await expect(page.getByText(other.resource.title)).toBeVisible();
  await expect(page.getByText("song is archived")).toBeHidden();
};

/**
 * Opens a link that the app answers by sending the user home. It shows part of
 * the page first and then loads home as a new page, which on a slow machine
 * cancels the header's request for the user. Home waits for that request here.
 */
const openAndBeSentHome = async (page: Page, path: string) => {
  const isHome = (url: URL) => url.pathname === "/";
  const headerLoaded = page.waitForEvent(
    "requestfinished",
    (request) =>
      page.url().endsWith(path) && request.url().includes("user.getUser"),
  );
  await page.route(isHome, async (route) => {
    await headerLoaded;
    await route.continue();
  });
  await page.goto(path);
  await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
  await page.unroute(isHome);
};

type Refused = {
  request: (api: Api, organizationId: string) => Promise<unknown>;
  code: string;
  message?: string;
};

/**
 * Sends each request twice. First as part of the user's own organization with
 * the other organization's records, then as part of the other organization.
 */
const expectAllRefused = async (page: Page, requests: Refused[]) => {
  const api = createApi(page);
  await expectRefused(
    requests.flatMap(({ request, code, message }) => {
      const name = /api\.(\w+\.\w+)/.exec(request.toString())?.[1] ?? "request";
      return [
        {
          name: `${name} with their records`,
          send: () => request(api, organizationId),
          code,
          message,
        },
        {
          name: `${name} in their organization`,
          send: () => request(api, other.id),
          code: "FORBIDDEN",
          message: "FORBIDDEN",
        },
      ];
    }),
  );
};

const firstSetSong = { setSectionSongId: other.setSectionSongs.first.id };
const secondSetSong = { setSectionSongId: other.setSectionSongs.second.id };
const opening = { setSectionId: other.sections.opening.id };
const closing = { setSectionId: other.sections.closing.id };
const otherSet = { setId: other.set.id };
const otherSong = { songId: other.songs.first.id };

test.describe("member", () => {
  test.use({ role: "member" });

  test("links to another organization show nothing", async ({
    page,
    proof,
  }) => {
    await proof.check("other-dashboard-link", async () => {
      await proof.expectRefusal("set.getOrganizationSets", async () => {
        await page.goto(otherPaths.dashboard);
        await expect(page.getByText("Something went wrong")).toBeVisible();
      });
      await expectNothingOfOther(page);
    });

    await proof.check("other-set-link", async () => {
      await proof.expectRefusal("set.get", async () => {
        await page.goto(otherPaths.set);
        await expect(page.getByText("Something went wrong")).toBeVisible();
      });
      await expectNothingOfOther(page);
      await proof.capture("their link");
      // The user's own organization in the link, with the other's set.
      await proof.expectRefusal(
        "set.get",
        async () => {
          await page.goto(paths.set(other.set.id));
          await expect(page.getByText("Something went wrong")).toBeVisible();
        },
        400,
      );
      await expectNothingOfOther(page);
    });

    await proof.check("other-song-link", async () => {
      await openAndBeSentHome(page, otherPaths.song);
      await expect(
        page.getByRole("heading", { name: "Upcoming sets" }),
      ).toBeVisible();
      await expectNothingOfOther(page);
      await proof.capture("sent home");
      await proof.expectRefusal("song.get", async () => {
        const refused = page.waitForResponse(
          (response) =>
            response.url().includes("/song.get?") && response.status() === 403,
        );
        await page.goto(paths.song(other.songs.first.id));
        await refused;
        // The page stays empty once it stops loading.
        await expect(
          page.getByRole("heading", { name: "Song details" }),
        ).toHaveCount(0);
      });
      await expectNothingOfOther(page);
    });
  });

  test("lists and search leave out another organization", async ({
    page,
    proof,
  }) => {
    await proof.check("other-not-listed", async () => {
      await page.goto(paths.dashboard);
      await expect(
        page.getByRole("link", { name: `Open ${e2eData.eventType.name} set` }),
      ).toBeVisible();
      await expectNothingOfOther(page);
      const search = await searchFor(page, "E2E");
      await expect(search.getByText(e2eData.songs.first.name)).toBeVisible();
      await expectNothingOfOther(page);
      await proof.capture("search for every song");
      await search
        .getByPlaceholder("Search songs or tags")
        .fill(other.songs.first.name);
      await expect(
        search.getByText(`No results found for "${other.songs.first.name}"`),
      ).toBeVisible();
    });
  });

  test("requests cannot read another organization", async ({ page, proof }) => {
    await proof.check("other-read", async () => {
      await page.goto(paths.dashboard);
      const api = createApi(page);
      const own = { organizationId };

      // The same requests answer for the user's own records.
      const ownSet = { ...own, setId: e2eIds.setId };
      expect((await api.set.get.query(ownSet)).id).toBe(e2eIds.setId);
      expect(await api.setSection.getSectionsForSet.query(ownSet)).toHaveLength(
        4,
      );
      expect(
        await api.song.getPlayHistory.query({
          ...own,
          songId: e2eIds.firstSongId,
        }),
      ).toHaveLength(1);

      await expectAllRefused(page, [
        {
          request: (api, organizationId) =>
            api.set.get.query({ organizationId, ...otherSet }),
          code: "BAD_REQUEST",
          message:
            "Organization ID does not match authenticated user's team ID",
        },
        {
          request: (api, organizationId) =>
            api.setSection.get.query({ organizationId, ...opening }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.song.get.query({ organizationId, ...otherSong }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.resource.getBySongId.query({ organizationId, ...otherSong }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.songTag.getBySongId.query({ organizationId, ...otherSong }),
          code: "FORBIDDEN",
        },
      ]);

      const theirs = { organizationId: other.id };
      const range = {
        from: new Date("2000-01-01"),
        to: new Date("2100-01-01"),
      };
      await expectRefused(
        Object.entries({
          sections: () =>
            api.setSection.getSectionsForSet.query({ ...theirs, ...otherSet }),
          "play history": () =>
            api.song.getPlayHistory.query({ ...theirs, ...otherSong }),
          "last play": () =>
            api.song.getLastPlayInstance.query({ ...theirs, ...otherSong }),
          sets: () => api.set.getOrganizationSets.query(theirs),
          "upcoming sets": () => api.set.getUpcoming.query(theirs),
          "all sets": () =>
            api.set.getInfinite.query({ ...theirs, dateRange: range }),
          search: () =>
            api.song.search.query({ ...theirs, searchInput: "E2E" }),
        }).map(([name, send]) => ({
          name: `${name} in their organization`,
          send,
          code: "FORBIDDEN",
          message: "FORBIDDEN",
        })),
      );

      // These answer with a list, which must have nothing of the other's.
      const infinite = await api.set.getInfinite.query({
        ...own,
        dateRange: range,
      });
      const found = await api.song.search.query({
        ...own,
        searchInput: "E2E",
        limit: 50,
      });
      expect(found.length).toBeGreaterThan(0);
      expect({
        sections: await api.setSection.getSectionsForSet.query({
          ...own,
          ...otherSet,
        }),
        playHistory: await api.song.getPlayHistory.query({
          ...own,
          ...otherSong,
        }),
        lastPlay: await api.song.getLastPlayInstance.query({
          ...own,
          ...otherSong,
        }),
        sets: (await api.set.getOrganizationSets.query(own)).map(
          ({ id }) => id,
        ),
        upcomingSets: (await api.set.getUpcoming.query(own)).map(
          ({ setId }) => setId,
        ),
        allSets: infinite.sets.map(({ id }) => id),
        foundOther: JSON.stringify(found).includes("Riverside"),
      }).toEqual({
        sections: [],
        playHistory: [],
        lastPlay: undefined,
        sets: [e2eIds.setId],
        upcomingSets: [e2eIds.setId],
        allSets: [e2eIds.setId],
        foundOther: false,
      });
    });
  });

  test("requests cannot read another user", async ({ page, proof }) => {
    await proof.check("other-user-read", async () => {
      // The signed-in home page finds the dashboard from their membership.
      await page.goto("/");
      await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
      await expect(
        page.getByRole("heading", { name: "Upcoming sets" }),
      ).toBeVisible();
      const api = createApi(page);
      const own = { userId: process.env.E2E_CLERK_USER_ID! };

      // The same requests answer for the signed-in user.
      const user = await api.user.getUser.query(own);
      expect(
        user?.memberships.map(({ organizationId }) => organizationId),
      ).toEqual([organizationId]);
      const membership = await api.organizationMemberships.forUser.query(own);
      expect(membership?.organizationId).toBe(organizationId);

      // A user who exists and one who does not get the same answer.
      await expectRefused(
        [
          { who: "another user", userId: other.admin.id },
          { who: "an unknown user", userId: "user_e2e_unknown" },
        ].flatMap(({ who, userId }) =>
          Object.entries({
            "user.getUser": () => api.user.getUser.query({ userId }),
            "organizationMemberships.forUser": () =>
              api.organizationMemberships.forUser.query({ userId }),
          }).map(([name, send]) => ({
            name: `${name} for ${who}`,
            send,
            code: "FORBIDDEN",
            message: "FORBIDDEN",
          })),
        ),
      );
    });
  });

  test("requests cannot change another organization's sets", async ({
    page,
    proof,
  }) => {
    await proof.check("other-set-change", async () => {
      await page.goto(paths.dashboard);
      const eventTypeId = e2eIds.eventTypeId;
      const date = "2099-01-01";
      await expectOtherUnchanged(() =>
        expectAllRefused(page, [
          {
            request: (api, organizationId) =>
              api.set.updateNotes.mutate({
                organizationId,
                ...otherSet,
                notes: "Changed",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.set.updateDetails.mutate({
                organizationId,
                ...otherSet,
                date,
                eventTypeId,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.set.duplicate.mutate({
                organizationId,
                setToDuplicateId: other.set.id,
                date,
                eventTypeId,
                notes: null,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.create.mutate({
                organizationId,
                ...otherSet,
                position: 2,
                sectionTypeId: e2eIds.fullBandSectionTypeId,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.changeType.mutate({
                organizationId,
                id: other.sections.opening.id,
                sectionTypeId: e2eIds.fullBandSectionTypeId,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.swapWithNext.mutate({
                organizationId,
                ...opening,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.swapWithPrevious.mutate({
                organizationId,
                ...closing,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.moveToFirst.mutate({ organizationId, ...closing }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSection.moveToLast.mutate({ organizationId, ...opening }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.create.mutate({
                organizationId,
                ...opening,
                songId: e2eIds.firstSongId,
                position: 0,
                key: "c",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.addAndReorderSongs.mutate({
                organizationId,
                ...opening,
                newSong: { songId: e2eIds.firstSongId, key: "c" },
                newSongTempId: e2eIds.tagId,
                orderedSongIds: [e2eIds.tagId],
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.swapSongWithNext.mutate({
                organizationId,
                ...firstSetSong,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.swapSongWithPrevious.mutate({
                organizationId,
                ...secondSetSong,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.moveSongToNextSection.mutate({
                organizationId,
                ...firstSetSong,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.moveSongToPreviousSection.mutate({
                organizationId,
                ...firstSetSong,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.replaceSong.mutate({
                organizationId,
                ...firstSetSong,
                replacementSongId: other.songs.second.id,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.updateDetails.mutate({
                organizationId,
                id: other.setSectionSongs.first.id,
                key: "c",
                notes: "Changed",
              }),
            code: "FORBIDDEN",
          },
          {
            // One of the user's own set songs, moved into the other's set.
            request: (api, organizationId) =>
              api.setSectionSong.updateDetails.mutate({
                organizationId,
                id: e2eIds.firstSetSectionSongId,
                ...opening,
              }),
            code: "FORBIDDEN",
          },
        ]),
      );
      await showOtherSet(page);
    });
  });

  test("another organization's order survives a mixed reorder", async ({
    page,
    proof,
  }) => {
    await proof.check("other-set-reorder", async () => {
      await page.goto(paths.dashboard);
      const newSongTempId = e2eIds.tagId;
      await expectOtherUnchanged(async () => {
        // The new song and section are the user's own, so this is accepted.
        const { success } = await createApi(
          page,
        ).setSectionSong.addAndReorderSongs.mutate({
          organizationId,
          setSectionId: e2eIds.fullBandSectionId,
          newSong: { songId: e2eIds.secondSongId, key: "c" },
          newSongTempId,
          orderedSongIds: [
            other.setSectionSongs.second.id,
            newSongTempId,
            e2eIds.firstSetSectionSongId,
            other.setSectionSongs.first.id,
          ],
        });
        expect(success).toBe(true);
      });
      expect(
        await db
          .select({
            songId: setSectionSongs.songId,
            position: setSectionSongs.position,
          })
          .from(setSectionSongs)
          .where(eq(setSectionSongs.setSectionId, e2eIds.fullBandSectionId))
          .orderBy(asc(setSectionSongs.position)),
      ).toEqual([
        { songId: e2eIds.secondSongId, position: 0 },
        { songId: e2eIds.firstSongId, position: 1 },
      ]);
      await showOtherSet(page);
    });
  });

  test("requests cannot change another organization's songs", async ({
    page,
    proof,
  }) => {
    await proof.check("other-song-change", async () => {
      await page.goto(paths.dashboard);
      const otherResource = { resourceId: other.resource.id };
      await expectOtherUnchanged(() =>
        expectAllRefused(page, [
          {
            request: (api, organizationId) =>
              api.song.updateName.mutate({
                organizationId,
                ...otherSong,
                name: "Changed",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.song.updateNotes.mutate({
                organizationId,
                id: other.songs.first.id,
                notes: "Changed",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.song.updatePreferredKey.mutate({
                organizationId,
                ...otherSong,
                preferredKey: "c",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.song.updateFavoriteStatus.mutate({
                organizationId,
                ...otherSong,
                isFavorite: true,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.songTag.create.mutate({
                organizationId,
                ...otherSong,
                tagId: e2eIds.tagId,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.songTag.delete.mutate({
                organizationId,
                ...otherSong,
                tagId: other.tag.id,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.resource.create.mutate({
                organizationId,
                ...otherSong,
                url: "https://example.com/added",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.resource.update.mutate({
                organizationId,
                ...otherResource,
                title: "Changed",
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.resource.refreshMetadata.mutate({
                organizationId,
                ...otherResource,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.resource.delete.mutate({ organizationId, ...otherResource }),
            code: "FORBIDDEN",
          },
        ]),
      );
      await showOtherSong(page);
    });
  });

  test("another organization's records cannot be borrowed", async ({
    page,
    proof,
  }) => {
    await proof.check("other-borrow", async () => {
      await page.goto(paths.set());
      const ownSection = { setSectionId: e2eIds.fullBandSectionId };
      const ownSetSong = { setSectionSongId: e2eIds.firstSetSectionSongId };
      await expectAllRefused(page, [
        {
          request: (api, organizationId) =>
            api.setSectionSong.create.mutate({
              organizationId,
              ...ownSection,
              ...otherSong,
              position: 0,
              key: "c",
            }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.setSectionSong.addAndReorderSongs.mutate({
              organizationId,
              ...ownSection,
              newSong: { ...otherSong, key: "c" },
              newSongTempId: e2eIds.tagId,
              orderedSongIds: [e2eIds.tagId],
            }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.setSectionSong.replaceSong.mutate({
              organizationId,
              ...ownSetSong,
              replacementSongId: other.songs.first.id,
            }),
          code: "BAD_REQUEST",
          message: "Cannot replace with a song from a different organization",
        },
        {
          request: (api, organizationId) =>
            api.setSectionSong.updateDetails.mutate({
              organizationId,
              id: e2eIds.firstSetSectionSongId,
              ...otherSong,
            }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.setSection.create.mutate({
              organizationId,
              setId: e2eIds.setId,
              position: 4,
              sectionTypeId: other.sectionTypes.opening.id,
            }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.setSection.changeType.mutate({
              organizationId,
              id: e2eIds.fullBandSectionId,
              sectionTypeId: other.sectionTypes.opening.id,
            }),
          code: "FORBIDDEN",
        },
        {
          request: (api, organizationId) =>
            api.songTag.create.mutate({
              organizationId,
              songId: e2eIds.firstSongId,
              tagId: other.tag.id,
            }),
          code: "FORBIDDEN",
        },
      ]);
      await page.reload();
      await expect(page.getByText(e2eData.songs.first.name)).toBeVisible();
      await expect(page.getByTestId("set-section-card")).toHaveCount(4);
      await expectNothingOfOther(page);
    });
  });

  test("a user cannot let themselves in", async ({ page, proof }) => {
    await proof.check("other-join", async () => {
      await page.goto(paths.dashboard);
      // The API has no such requests, so its types do not know them either.
      const api = getUntypedClient(createApi(page));
      const userId = process.env.E2E_CLERK_USER_ID!;
      const code = "NOT_FOUND";
      await expectOtherUnchanged(() =>
        expectRefused([
          ...(["member", "admin", "owner"] as const).map((permissionType) => ({
            name: `joining as ${permissionType}`,
            send: () =>
              api.mutation("organizationMemberships.create", {
                organizationId: other.id,
                userId,
                permissionType,
              }),
            code,
          })),
          {
            name: "adding someone else to an organization without members",
            send: () =>
              api.mutation("organizationMemberships.create", {
                organizationId: e2eIds.placeholderHomeOrganizationId,
                userId: other.admin.id,
                permissionType: "admin",
              }),
            code,
          },
          {
            name: "deleting the organization",
            send: () =>
              api.mutation("organization.delete", { organizationId: other.id }),
            code,
          },
        ]),
      );
      await proof.expectRefusal("set.getOrganizationSets", async () => {
        await page.goto(otherPaths.dashboard);
        await expect(page.getByText("Something went wrong")).toBeVisible();
      });
      await expectNothingOfOther(page);
    });
  });
});

test.describe("admin", () => {
  test("an admin's rights stop at their own organization", async ({
    page,
    proof,
  }) => {
    await proof.check("other-admin-actions", async () => {
      await page.goto(paths.dashboard);
      const unusedSong = { songId: other.songs.unused.id };
      await expectOtherUnchanged(() =>
        expectAllRefused(page, [
          {
            request: (api, organizationId) =>
              api.set.archive.mutate({ organizationId, ...otherSet }),
            code: "NOT_FOUND",
          },
          {
            request: (api, organizationId) =>
              api.set.unarchive.mutate({ organizationId, ...otherSet }),
            code: "NOT_FOUND",
          },
          {
            request: (api, organizationId) =>
              api.set.delete.mutate({ organizationId, ...otherSet }),
            code: "NOT_FOUND",
          },
          {
            request: (api, organizationId) =>
              api.setSection.delete.mutate({ organizationId, ...opening }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.setSectionSong.delete.mutate({
                organizationId,
                ...firstSetSong,
              }),
            code: "FORBIDDEN",
          },
          {
            request: (api, organizationId) =>
              api.song.archive.mutate({ organizationId, ...unusedSong }),
            code: "NOT_FOUND",
          },
          {
            request: (api, organizationId) =>
              api.song.unarchive.mutate({ organizationId, ...unusedSong }),
            code: "NOT_FOUND",
          },
          {
            request: (api, organizationId) =>
              api.song.delete.mutate({ organizationId, ...unusedSong }),
            code: "NOT_FOUND",
          },
        ]),
      );
      await showOtherSet(page);
    });
  });
});
