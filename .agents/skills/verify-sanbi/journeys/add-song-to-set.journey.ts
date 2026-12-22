import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { and, eq } from "drizzle-orm";

import { formatFriendlyDate } from "@lib/date";
import { db } from "@server/db";
import { sets, setSections, setSectionSongs } from "@server/db/schema";

import { getSectionCard, getSongKey, paths, pickSong, searchFor } from "./app";
import { expect, type Page, test } from "./proof";

const song = {
  id: e2eIds.addSongToSetDesktopSongId,
  ...e2eData.set.addSongToSet.desktopSong,
};
const { fullBand, prayer } = e2eData.sectionTypes;
const songNotes = "Verify: bring the band in on the bridge.";

const findAddedSongs = () =>
  db
    .select({
      setSectionId: setSectionSongs.setSectionId,
      key: setSectionSongs.key,
      position: setSectionSongs.position,
      notes: setSectionSongs.notes,
    })
    .from(setSectionSongs)
    .where(eq(setSectionSongs.songId, song.id));

const expectSongInSection = async (
  page: Page,
  sectionName: string,
  key: string,
) => {
  const row = getSectionCard(page, sectionName)
    .getByTestId("song-content")
    .filter({ hasText: song.name });
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await expect(getSongKey(row, key)).toBeVisible();
  await expect(row).toContainText(songNotes);
};

/** Completes the five-step dialog that opens from a song. */
const addFromSongDialog = async (page: Page) => {
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Add to which set?" }),
  ).toBeVisible();
  await dialog
    .getByTestId("set-selection-set-item")
    .filter({ hasText: formatFriendlyDate(e2eData.set.date) })
    .first()
    .click();
  await dialog
    .getByTestId("set-section-selection-card")
    .filter({ hasText: prayer })
    .getByRole("button", { name: /Select/ })
    .click();
  await dialog.getByRole("button", { name: "Confirm song position" }).click();
  await dialog.getByRole("button", { name: "D", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Review" })).toBeVisible();
  await dialog.getByLabel("Song notes").fill(songNotes);
  await dialog.getByRole("button", { name: "Add song to set" }).click();
  await expect(page.getByText("Song added to set!")).toBeVisible();
  await expect(dialog).toBeHidden();
};

const expectStoredInPrayerSection = async (page: Page) => {
  expect(await findAddedSongs()).toEqual([
    {
      setSectionId: e2eIds.prayerSectionId,
      key: "d",
      position: 1,
      notes: songNotes,
    },
  ]);
  await page.goto(paths.set());
  await expectSongInSection(page, prayer, "D");
};

test("a song can be added from a set section", async ({ page, proof }) => {
  await page.goto(paths.set());
  const openFromSection = () =>
    page
      .getByRole("button", { name: `Add song to ${fullBand} section` })
      .click();
  const dialog = page.getByRole("dialog");

  await proof.check("add-song-cancel", async () => {
    await openFromSection();
    await pickSong(dialog, song.name);
    await proof.capture("draft");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await findAddedSongs()).toEqual([]);
  });

  await proof.check("add-song-from-section", async () => {
    await openFromSection();
    await pickSong(dialog, song.name);
    await expect(dialog.getByRole("radio", { name: fullBand })).toBeChecked();
    await dialog.getByRole("combobox", { name: "Song key" }).click();
    await page.getByRole("option", { name: "D", exact: true }).click();
    await dialog.getByLabel("Song notes").fill(songNotes);
    await proof.capture("filled form");
    await dialog.getByRole("button", { name: "Add song", exact: true }).click();
    await expect(page.getByText("Song added to the set!")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expectSongInSection(page, fullBand, "D");
  });

  await proof.check("add-song-stored", async () => {
    expect(await findAddedSongs()).toEqual([
      {
        setSectionId: e2eIds.fullBandSectionId,
        key: "d",
        position: 1,
        notes: songNotes,
      },
    ]);
    await page.reload();
    await expectSongInSection(page, fullBand, "D");
    await expect(page.getByText("5 songs", { exact: true })).toBeVisible();
  });
});

test("a song can be added from the set header", async ({ page, proof }) => {
  await proof.check("add-song-from-header", async () => {
    await page.goto(paths.set());
    await page.getByRole("button", { name: "Add a song" }).click();
    const dialog = page.getByRole("dialog");
    await pickSong(dialog, song.name);
    const submit = dialog.getByRole("button", {
      name: "Add song",
      exact: true,
    });
    // No section is chosen for you here, unlike the button on a section.
    await expect(submit).toBeDisabled();
    await dialog.getByRole("radio", { name: prayer }).click();
    await dialog.getByLabel("Song notes").fill(songNotes);
    await proof.capture("filled form");
    await submit.click();
    await expect(page.getByText("Song added to the set!")).toBeVisible();
    await page.reload();
    await expectSongInSection(page, prayer, "A");
  });
});

test("a song can be added to an empty set", async ({ page, proof }) => {
  const [emptySet] = await db
    .insert(sets)
    .values({
      eventTypeId: e2eIds.eventTypeId,
      date: "2099-07-04",
      organizationId: e2eIds.organizationId,
      isArchived: false,
    })
    .returning();
  const setId = emptySet!.id;

  await proof.check("add-song-from-empty-set", async () => {
    await page.goto(paths.set(setId));
    await expect(page.getByText("No songs... yet")).toBeVisible();
    await proof.capture("empty set");
    await page.getByRole("button", { name: "Add a song" }).click();
    const dialog = page.getByRole("dialog");
    await pickSong(dialog, song.name);
    await dialog.getByRole("combobox", { name: "Add a set section" }).click();
    await page.getByRole("option", { name: fullBand }).click();
    await dialog.getByRole("button", { name: "Add section to set" }).click();
    await expect(dialog.getByRole("radio", { name: fullBand })).toBeChecked();
    await dialog.getByLabel("Song notes").fill(songNotes);
    await dialog.getByRole("button", { name: "Add song", exact: true }).click();
    await expect(page.getByText("Song added to the set!")).toBeVisible();
    await page.reload();
    await expectSongInSection(page, fullBand, "A");
    const [section] = await db
      .select({ id: setSections.id })
      .from(setSections)
      .where(and(eq(setSections.setId, setId), eq(setSections.position, 0)));
    expect((await findAddedSongs())[0]?.setSectionId).toBe(section?.id);
  });
});

test("a song can be added from its own page", async ({ page, proof }) => {
  await proof.check("add-song-from-song", async () => {
    await page.goto(paths.song(song.id));
    await page.getByRole("button", { name: "Add to a set" }).click();
    await addFromSongDialog(page);
    await expectStoredInPrayerSection(page);
  });
});

test("a song can be added from global search", async ({ page, proof }) => {
  await proof.check("add-song-from-search", async () => {
    await page.goto(paths.dashboard);
    const search = await searchFor(page, song.name);
    await search
      .getByRole("button", { name: `Open actions for ${song.name}` })
      .click();
    await page.getByRole("menuitem", { name: /Add to a set/ }).click();
    await addFromSongDialog(page);
    await expectStoredInPrayerSection(page);
  });
});
