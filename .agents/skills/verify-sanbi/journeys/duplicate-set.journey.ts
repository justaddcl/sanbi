import { type Locator } from "@playwright/test";
import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { asc, eq } from "drizzle-orm";

import { formatDate } from "@lib/date";
import { db } from "@server/db";
import {
  eventTypes,
  sets,
  setSections,
  setSectionSongs,
} from "@server/db/schema";

import { getSectionCard, getSongKey, paths } from "./app";
import { expect, type Page, test } from "./proof";

const { fullBand, prayer, songDetailDesktop, songDetailMobile } =
  e2eData.sectionTypes;
const { desktopSong, mobileSong } = e2eData.set.addSongToSet;

const copy = {
  eventType: "E2E Midweek Copy",
  notes: "Verify: notes written for the copy only.",
};

/** The source as it should read, once `prepareSource` has run. */
type SourceSection = {
  name: string;
  songs: { name: string; setNotes: string; key: string }[];
};

const sourceSections: SourceSection[] = [
  {
    name: prayer,
    songs: [{ ...e2eData.songs.second, key: "C" }],
  },
  {
    name: fullBand,
    songs: [
      { ...e2eData.songs.first, key: "G" },
      { name: desktopSong.name, setNotes: "", key: "E" },
      { name: mobileSong.name, setNotes: "Verify: end on a hold.", key: "A" },
    ],
  },
  {
    name: songDetailDesktop,
    songs: [{ ...e2eData.songs.songDetailDesktopAnchor, key: "G" }],
  },
  {
    name: songDetailMobile,
    songs: [{ ...e2eData.songs.songDetailMobileAnchor, key: "C" }],
  },
];

const sourceSongs = sourceSections.flatMap(({ songs }) => songs);

/**
 * Makes the source able to expose a wrong copy. The seed has one song in each
 * section and stores everything in the order it is shown.
 */
const prepareSource = async () => {
  await db.insert(eventTypes).values({
    name: copy.eventType,
    organizationId: e2eIds.organizationId,
  });
  // Stored last song first, so position is the only record of the order.
  for (const [position, songId, key, notes] of [
    [2, e2eIds.addSongToSetMobileSongId, "a", "Verify: end on a hold."],
    [1, e2eIds.addSongToSetDesktopSongId, "e", null],
  ] as const) {
    await db.insert(setSectionSongs).values({
      setSectionId: e2eIds.fullBandSectionId,
      songId,
      position,
      key,
      notes,
      organizationId: e2eIds.organizationId,
    });
  }
  // Swaps the first two sections.
  for (const [id, position] of [
    [e2eIds.prayerSectionId, 0],
    [e2eIds.fullBandSectionId, 1],
  ] as const) {
    await db
      .update(setSections)
      .set({ position })
      .where(eq(setSections.id, id));
  }
};

const readRows = async () => ({
  sets: await db.select().from(sets).orderBy(asc(sets.id)),
  sections: await db.select().from(setSections).orderBy(asc(setSections.id)),
  songs: await db
    .select()
    .from(setSectionSongs)
    .orderBy(asc(setSectionSongs.id)),
});

/** A set's sections and songs in playing order. */
const readSetList = (setId: string) =>
  db.query.setSections.findMany({
    where: eq(setSections.setId, setId),
    orderBy: asc(setSections.position),
    with: { songs: { orderBy: asc(setSectionSongs.position) } },
  });

/** What a copy should share with its source. */
const toContent = (setList: Awaited<ReturnType<typeof readSetList>>) =>
  setList.map(({ position, sectionTypeId, organizationId, songs }) => ({
    position,
    sectionTypeId,
    organizationId,
    songs: songs.map(({ songId, position, key, notes, organizationId }) => ({
      songId,
      position,
      key,
      notes,
      organizationId,
    })),
  }));

const toIds = (setList: Awaited<ReturnType<typeof readSetList>>) =>
  setList.flatMap(({ id, songs }) => [id, ...songs.map((song) => song.id)]);

const getSetId = (page: Page) =>
  new URL(page.url()).pathname.split("/").at(-1)!;

const getNumberedNames = () =>
  sourceSongs.map(
    (song, index) => new RegExp(`^${index + 1}\\..*${song.name}`),
  );

/** Every section and song row on a set's page, as written. */
const readScreen = async (page: Page) => {
  const cards = await page.getByTestId("set-section-card").all();
  return Promise.all(
    cards.map(async (card) => ({
      name: await card.getByRole("heading").textContent(),
      songs: await card.getByTestId("song-content").allTextContents(),
    })),
  );
};

/** Opens the source set and confirms it reads as prepared. */
const openSource = async (page: Page) => {
  await page.goto(paths.set());
  await expect(
    page.getByTestId("set-section-card").getByRole("heading"),
  ).toHaveText(sourceSections.map(({ name }) => name));
  for (const { name, songs } of sourceSections) {
    const rows = getSectionCard(page, name).getByTestId("song-content");
    await expect(rows).toHaveCount(songs.length);
    for (const [index, song] of songs.entries()) {
      await expect(rows.nth(index)).toContainText(song.name);
      await expect(rows.nth(index)).toContainText(song.setNotes);
      await expect(getSongKey(rows.nth(index), song.key)).toBeVisible();
    }
  }
};

const openDialog = async (page: Page) => {
  // The set's own menu comes before those of its sections and songs.
  await page.getByRole("button", { name: "Open actions menu" }).first().click();
  await page
    .getByRole("menuitem", { name: "Duplicate set action", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Duplicate set" });
  await expect(dialog).toBeVisible();
  return dialog;
};

const getSubmit = (dialog: Locator) =>
  dialog.getByRole("button", { name: "Duplicate set", exact: true });
const getDate = (dialog: Locator) =>
  dialog.getByRole("button", { name: /^(Pick a date|\w+ \d+\w\w, \d{4})$/ });
const getEventType = (dialog: Locator, name = "Select event type") =>
  dialog.getByRole("combobox", { name, exact: true });
const getNotes = (dialog: Locator) =>
  dialog.getByRole("textbox", { name: "Set notes" });

/**
 * Picks the 15th of next month from the calendar, which is always in the future
 * and never at a month's end. Returns it as it is stored.
 */
const pickDate = async (page: Page, dialog: Locator) => {
  await getDate(dialog).click();
  const calendar = page.getByRole("grid");
  const thisMonth = await calendar.getAttribute("aria-label");
  await page.getByRole("button", { name: "Go to the Next Month" }).click();
  await expect(calendar).not.toHaveAttribute("aria-label", thisMonth!);
  const [month, year] = (await calendar.getAttribute("aria-label"))!.split(" ");
  await page
    .getByRole("button", { name: new RegExp(`${month} 15th, ${year}`) })
    .click();
  await expect(getDate(dialog)).toHaveText(`${month} 15th, ${year}`);
  return new Date(`${month} 15, ${year}`).toLocaleDateString("en-CA");
};

const pickEventType = async (page: Page, dialog: Locator) => {
  await getEventType(dialog).click();
  await page.getByRole("option", { name: copy.eventType }).click();
  await expect(getEventType(dialog, copy.eventType)).toBeVisible();
};

const fillForm = async (page: Page, dialog: Locator, notes = copy.notes) => {
  const date = await pickDate(page, dialog);
  await pickEventType(page, dialog);
  await getNotes(dialog).fill(notes);
  return date;
};

const expectEmptyForm = async (dialog: Locator) => {
  await expect(getDate(dialog)).toHaveText("Pick a date");
  await expect(getEventType(dialog)).toBeVisible();
  await expect(getNotes(dialog)).toHaveValue("");
  await expect(getSubmit(dialog)).toBeDisabled();
};

/** Waits for the app to leave the source for the copy it made. */
const expectCopyOpened = async (page: Page, date: string) => {
  await expect(page.getByText("Set duplicated!")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).not.toHaveURL(new RegExp(paths.set()), {
    timeout: 30_000,
  });
  await expect(page).toHaveURL(new RegExp(`${paths.set("")}[0-9a-f-]{36}$`));
  await expect(
    page.getByRole("heading", { name: formatDate(date, { month: "long" }) }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog")).toBeHidden();
};

/** Duplicates the source set from its page and leaves the copy open. */
const duplicate = async (page: Page, notes?: string) => {
  await openSource(page);
  const dialog = await openDialog(page);
  const date = await fillForm(page, dialog, notes);
  await getSubmit(dialog).click();
  await expectCopyOpened(page, date);
  return { date, setId: getSetId(page) };
};

test.beforeEach(prepareSource);

test("the form starts empty and needs a date and an event type", async ({
  page,
  proof,
}) => {
  await openSource(page);

  await proof.check("duplicate-set-form", async () => {
    const dialog = await openDialog(page);
    await expectEmptyForm(dialog);
    const preview = dialog.getByTestId("song-content");
    // The songs are folded away on small screens.
    if (proof.viewport === "mobile") {
      await expect(preview).toHaveCount(0);
      await dialog.getByRole("button", { name: "Songs" }).click();
    }
    await expect(preview).toHaveText(getNumberedNames());
    for (const { name } of sourceSections) {
      await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    }
  });

  await proof.check("duplicate-set-required", async () => {
    const dialog = page.getByRole("dialog", { name: "Duplicate set" });
    await getNotes(dialog).fill(copy.notes);
    await expect(getSubmit(dialog)).toBeDisabled();
    await pickDate(page, dialog);
    await expect(getSubmit(dialog)).toBeDisabled();
    await proof.capture("date only");
    await pickEventType(page, dialog);
    await expect(getSubmit(dialog)).toBeEnabled();
    await dialog.getByRole("button", { name: "Clear date" }).click();
    await expect(getSubmit(dialog)).toBeDisabled();
    await proof.capture("event type only");
    await pickDate(page, dialog);
    await getNotes(dialog).fill("");
    await expect(getSubmit(dialog)).toBeEnabled();
  });
});

test("cancelling a filled form creates nothing", async ({ page, proof }) => {
  await openSource(page);
  const before = await readRows();

  await proof.check("duplicate-set-cancel", async () => {
    let dialog = await openDialog(page);
    await fillForm(page, dialog);
    await proof.capture("filled form");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await openSource(page);
    expect(await readRows()).toEqual(before);

    dialog = await openDialog(page);
    await expectEmptyForm(dialog);
    await fillForm(page, dialog);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await openSource(page);
    expect(await readRows()).toEqual(before);
  });
});

test("duplicating creates one set and opens it", async ({ page, proof }) => {
  await openSource(page);
  const before = await readRows();

  await proof.check("duplicate-set-create", async () => {
    const dialog = await openDialog(page);
    const date = await fillForm(page, dialog);
    await proof.capture("filled form");
    // Holds the request, to show that it cannot be sent twice.
    let sendRequest: (() => void) | undefined;
    const held = new Promise<void>((resolve) => (sendRequest = resolve));
    let requests = 0;
    await page.route(/set\.duplicate/, async (route) => {
      requests += 1;
      await held;
      await route.continue();
    });
    await getSubmit(dialog).click();
    await expect(getSubmit(dialog)).toBeDisabled();
    sendRequest?.();
    await expectCopyOpened(page, date);
    await expect(
      page.getByRole("heading", { name: copy.eventType }),
    ).toBeVisible();
    await expect(page.getByText(copy.notes)).toBeVisible();
    await expect(page.getByText(e2eData.set.notes)).toBeHidden();
    expect(requests).toBe(1);
    const added = (await readRows()).sets.filter(
      ({ id }) => !before.sets.some((set) => set.id === id),
    );
    expect(added).toEqual([
      expect.objectContaining({
        id: getSetId(page),
        date,
        notes: copy.notes,
        organizationId: e2eIds.organizationId,
        isArchived: false,
      }),
    ]);
  });
});

test("the copy shows everything in the source", async ({ page, proof }) => {
  await openSource(page);
  const source = await readScreen(page);

  await proof.check("duplicate-set-content", async () => {
    await duplicate(page);
    const expectSameAsSource = async () => {
      await expect.poll(() => readScreen(page)).toEqual(source);
      await expect(
        page.getByText(`${sourceSongs.length} songs`, { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(copy.notes)).toBeVisible();
    };
    await expectSameAsSource();
    await proof.capture("copy");
    await page.reload();
    await expectSameAsSource();
    await page.getByText(mobileSong.name).scrollIntoViewIfNeeded();
  });
});

test("the copy is stored as new rows", async ({ page, proof }) => {
  await proof.check("duplicate-set-stored", async () => {
    const { setId } = await duplicate(page);
    const source = await readSetList(e2eIds.setId);
    const copied = await readSetList(setId);
    expect(toContent(copied)).toEqual(toContent(source));
    const ids = [...toIds(source), ...toIds(copied), e2eIds.setId, setId];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

test("duplicating leaves the source set alone", async ({ page, proof }) => {
  const before = await readRows();

  await proof.check("duplicate-set-source", async () => {
    await duplicate(page);
    await openSource(page);
    await expect(page.getByText(e2eData.set.notes)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: e2eData.eventType.name }),
    ).toBeVisible();
    const after = await readRows();
    for (const table of ["sets", "sections", "songs"] as const) {
      const ids = new Set(before[table].map(({ id }) => id));
      expect(after[table].filter(({ id }) => ids.has(id))).toEqual(
        before[table],
      );
    }
  });
});

test("notes left empty are not taken from the source", async ({
  page,
  proof,
}) => {
  await proof.check("duplicate-set-no-notes", async () => {
    const { setId } = await duplicate(page, "");
    await expect(page.getByTestId("set-section-card")).toHaveCount(
      sourceSections.length,
    );
    await expect(page.getByText(e2eData.set.notes)).toBeHidden();
    expect(
      await db
        .select({ notes: sets.notes })
        .from(sets)
        .where(eq(sets.id, setId)),
    ).toEqual([{ notes: null }]);
  });
});

test.describe("as a member", () => {
  test.use({ role: "member" });

  test("a member can duplicate a set", async ({ page, proof }) => {
    await proof.check("duplicate-set-member", async () => {
      const { setId } = await duplicate(page);
      await expect(page.getByText(copy.notes)).toBeVisible();
      expect(toContent(await readSetList(setId))).toEqual(
        toContent(await readSetList(e2eIds.setId)),
      );
    });
  });
});
