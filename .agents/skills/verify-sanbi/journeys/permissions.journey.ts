import { type Locator } from "@playwright/test";
import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { eq } from "drizzle-orm";

import { db } from "@server/db";
import {
  organizationMemberships,
  sets,
  setSections,
  setSectionSongs,
  songs,
} from "@server/db/schema";

import { getSectionCard, paths } from "./app";
import { expect, type Page, test } from "./proof";

const setPath = paths.set();
// In no set and without a tag, so only permissions decide if it can be deleted.
const songId = e2eIds.addSongToSetFromSongDetailDesktopSongId;
const songPath = paths.song(songId);
const songName = e2eData.songs.addSongToSetFromSongDetailDesktop.name;
const sectionName = e2eData.sectionTypes.fullBand;
const sectionSongName = e2eData.songs.first.name;

const findSet = () =>
  db
    .select({ isArchived: sets.isArchived })
    .from(sets)
    .where(eq(sets.id, e2eIds.setId));
const findSong = () =>
  db
    .select({ isArchived: songs.isArchived })
    .from(songs)
    .where(eq(songs.id, songId));
const findSection = () =>
  db
    .select({ id: setSections.id })
    .from(setSections)
    .where(eq(setSections.id, e2eIds.fullBandSectionId));
const findSetSong = () =>
  db
    .select({ id: setSectionSongs.id })
    .from(setSectionSongs)
    .where(eq(setSectionSongs.id, e2eIds.firstSetSectionSongId));

/** The set or song's own menu comes before those of its sections and songs. */
const chooseAction = async (page: Page, action: string, root?: Locator) => {
  await (root ?? page.getByRole("main"))
    .getByRole("button", { name: "Open actions menu" })
    .first()
    .click();
  await page
    .getByRole("menuitem", { name: `${action} action`, exact: true })
    .click();
};

const confirm = (page: Page, name: string) =>
  page.getByRole("alertdialog").getByRole("button", { name }).click();

const getSetSong = (page: Page) =>
  getSectionCard(page, sectionName).getByText(sectionSongName);

test.describe("member", () => {
  test.use({ role: "member" });

  test("a member can edit a set", async ({ page, proof }) => {
    const newNotes = "Member note, doors open at nine.";
    await proof.check("member-edit", async () => {
      expect(
        await db
          .select({ role: organizationMemberships.permissionType })
          .from(organizationMemberships)
          .where(
            eq(organizationMemberships.organizationId, e2eIds.organizationId),
          ),
      ).toEqual([{ role: "member" }]);
      await page.goto(setPath);
      await page.getByRole("button", { name: "Edit notes" }).click();
      await page.getByRole("textbox").fill(newNotes);
      await page.getByRole("button", { name: "Save notes" }).click();
      await expect(page.getByText("Set notes updated!")).toBeVisible();
      await page.reload();
      await expect(page.getByText(newNotes)).toBeVisible();
    });
  });

  test("a member cannot archive or delete a set", async ({ page, proof }) => {
    await page.goto(setPath);

    await proof.check("member-set-archive", async () => {
      await proof.expectRefusal("set.archive", async () => {
        await chooseAction(page, "Archive set");
        await expect(
          page.getByText("Set could not be archived: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(getSetSong(page)).toBeVisible();
      await expect(page.getByText("set is archived")).toBeHidden();
      expect(await findSet()).toEqual([{ isArchived: false }]);
    });

    await proof.check("member-set-delete", async () => {
      await proof.expectRefusal("set.delete", async () => {
        await chooseAction(page, "Delete set");
        await confirm(page, "Delete set");
        await expect(
          page.getByText("Set could not be deleted: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(getSetSong(page)).toBeVisible();
      expect(await findSet()).toHaveLength(1);
    });
  });

  test("a member cannot restore a set", async ({ page, proof }) => {
    await db
      .update(sets)
      .set({ isArchived: true })
      .where(eq(sets.id, e2eIds.setId));
    await page.goto(setPath);

    await proof.check("member-set-unarchive", async () => {
      await proof.expectRefusal("set.unarchive", async () => {
        await page.getByRole("button", { name: "Unarchive this set" }).click();
        await expect(
          page.getByText("Set could not be unarchived: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(page.getByText("set is archived")).toBeVisible();
      expect(await findSet()).toEqual([{ isArchived: true }]);
    });
  });

  test("a member cannot archive or delete a song", async ({ page, proof }) => {
    await page.goto(songPath);

    await proof.check("member-song-archive", async () => {
      await proof.expectRefusal("song.archive", async () => {
        await chooseAction(page, "Archive");
        await expect(
          page.getByText("Song could not be archived: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(page.getByRole("heading", { name: songName })).toBeVisible();
      await expect(page.getByText("song is archived")).toBeHidden();
      expect(await findSong()).toEqual([{ isArchived: false }]);
    });

    await proof.check("member-song-delete", async () => {
      await proof.expectRefusal("song.delete", async () => {
        await chooseAction(page, "Delete song");
        await confirm(page, "Delete song");
        await expect(
          page.getByText("Song could not be deleted: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(page.getByRole("heading", { name: songName })).toBeVisible();
      expect(await findSong()).toHaveLength(1);
    });
  });

  test("a member cannot restore a song", async ({ page, proof }) => {
    await db
      .update(songs)
      .set({ isArchived: true })
      .where(eq(songs.id, songId));
    await page.goto(songPath);

    await proof.check("member-song-unarchive", async () => {
      await proof.expectRefusal("song.unarchive", async () => {
        await page.getByRole("button", { name: "Unarchive this song" }).click();
        await expect(
          page.getByText("Song could not be unarchived: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(page.getByText("song is archived")).toBeVisible();
      expect(await findSong()).toEqual([{ isArchived: true }]);
    });
  });

  test("a member cannot remove parts of a set", async ({ page, proof }) => {
    await page.goto(setPath);

    await proof.check("member-set-song-remove", async () => {
      await proof.expectRefusal("setSectionSong.delete", async () => {
        await chooseAction(
          page,
          "Remove from section",
          getSectionCard(page, sectionName)
            .locator("form")
            .filter({ hasText: sectionSongName }),
        );
        await confirm(page, "Remove song");
        await expect(
          page.getByText("Song could not be removed: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(getSetSong(page)).toBeVisible();
      expect(await findSetSong()).toHaveLength(1);
    });

    await proof.check("member-section-delete", async () => {
      await proof.expectRefusal("setSection.delete", async () => {
        await chooseAction(
          page,
          "Delete section",
          getSectionCard(page, sectionName),
        );
        await confirm(page, "Remove section");
        await expect(
          page.getByText("Section could not be removed: FORBIDDEN"),
        ).toBeVisible();
      });
      await proof.capture("refused");
      await page.reload();
      await expect(getSetSong(page)).toBeVisible();
      expect(await findSection()).toHaveLength(1);
    });
  });
});

test.describe("admin", () => {
  test("an admin can archive, restore and delete a set", async ({
    page,
    proof,
  }) => {
    await page.goto(setPath);

    await proof.check("admin-set-archive", async () => {
      await chooseAction(page, "Archive set");
      await expect(page.getByText("Set has been archived")).toBeVisible();
      await expect(page.getByText("set is archived")).toBeVisible();
      expect(await findSet()).toEqual([{ isArchived: true }]);
      await proof.capture("archived");
      await page.getByRole("button", { name: "Unarchive this set" }).click();
      await expect(page.getByText("Set has been unarchived")).toBeVisible();
      await expect(page.getByText("set is archived")).toBeHidden();
      expect(await findSet()).toEqual([{ isArchived: false }]);
    });

    await proof.check("admin-set-delete", async () => {
      await chooseAction(page, "Delete set");
      await confirm(page, "Delete set");
      await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
      await expect(
        page.getByRole("link", { name: `Open ${e2eData.eventType.name} set` }),
      ).toBeHidden();
      expect(await findSet()).toEqual([]);
    });
  });

  test("an admin can archive, restore and delete a song", async ({
    page,
    proof,
  }) => {
    await page.goto(songPath);

    await proof.check("admin-song-archive", async () => {
      await chooseAction(page, "Archive");
      await expect(page.getByText("Song has been archived")).toBeVisible();
      expect(await findSong()).toEqual([{ isArchived: true }]);
      await page.reload();
      await proof.capture("archived");
      await page.getByRole("button", { name: "Unarchive this song" }).click();
      await expect(page.getByText("Song has been unarchived")).toBeVisible();
      expect(await findSong()).toEqual([{ isArchived: false }]);
      await page.reload();
      await expect(page.getByRole("heading", { name: songName })).toBeVisible();
      await expect(page.getByText("song is archived")).toBeHidden();
    });

    await proof.check("admin-song-delete", async () => {
      await chooseAction(page, "Delete song");
      await confirm(page, "Delete song");
      await expect(page.getByText("Song deleted")).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
      expect(await findSong()).toEqual([]);
    });
  });

  test("an admin can remove parts of a set", async ({ page, proof }) => {
    await page.goto(setPath);

    await proof.check("admin-set-song-remove", async () => {
      await chooseAction(
        page,
        "Remove from section",
        getSectionCard(page, sectionName)
          .locator("form")
          .filter({ hasText: sectionSongName }),
      );
      await confirm(page, "Remove song");
      await expect(page.getByText("Song removed")).toBeVisible();
      await expect(getSetSong(page)).toBeHidden();
      expect(await findSetSong()).toEqual([]);
    });

    await proof.check("admin-section-delete", async () => {
      await chooseAction(
        page,
        "Delete section",
        getSectionCard(page, sectionName),
      );
      await confirm(page, "Remove section");
      await expect(page.getByText("Section removed")).toBeVisible();
      await expect(getSectionCard(page, sectionName)).toBeHidden();
      expect(await findSection()).toEqual([]);
    });
  });
});
