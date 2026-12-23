import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { asc, eq } from "drizzle-orm";

import { db } from "@server/db";
import { setSections, setSectionSongs } from "@server/db/schema";

import { getSectionCard, paths } from "./app";
import { expect, type Page, test } from "./proof";

const { fullBand, prayer, songDetailDesktop, songDetailMobile } =
  e2eData.sectionTypes;

const sectionIds = {
  [fullBand]: e2eIds.fullBandSectionId,
  [prayer]: e2eIds.prayerSectionId,
  [songDetailDesktop]: e2eIds.songDetailDesktopSectionId,
  [songDetailMobile]: e2eIds.songDetailMobileSectionId,
};

const toSong = (id: string, { name }: { name: string }) => ({ id, name });

const opener = toSong(e2eIds.firstSongId, e2eData.songs.first);
const middle = toSong(
  e2eIds.addSongToSetDesktopSongId,
  e2eData.set.addSongToSet.desktopSong,
);
const closer = toSong(
  e2eIds.addSongToSetMobileSongId,
  e2eData.set.addSongToSet.mobileSong,
);
const prayerSong = toSong(e2eIds.secondSongId, e2eData.songs.second);
const desktopSong = toSong(
  e2eIds.songDetailDesktopAnchorSongId,
  e2eData.songs.songDetailDesktopAnchor,
);
const mobileSong = toSong(
  e2eIds.songDetailMobileAnchorSongId,
  e2eData.songs.songDetailMobileAnchor,
);

type SetList = Record<keyof typeof sectionIds, { id: string; name: string }[]>;

const startingSetList: SetList = {
  [fullBand]: [opener, middle, closer],
  [prayer]: [prayerSong],
  [songDetailDesktop]: [desktopSong],
  [songDetailMobile]: [mobileSong],
};

/** The seed has one song in each section, so give the first section three. */
const addSongsToFirstSection = () =>
  db.insert(setSectionSongs).values(
    [middle, closer].map((song, index) => ({
      setSectionId: e2eIds.fullBandSectionId,
      songId: song.id,
      position: index + 1,
      key: "a" as const,
      organizationId: e2eIds.organizationId,
    })),
  );

const findStoredSongs = () =>
  db
    .select({
      setSectionId: setSectionSongs.setSectionId,
      songId: setSectionSongs.songId,
      position: setSectionSongs.position,
    })
    .from(setSectionSongs)
    .innerJoin(setSections, eq(setSections.id, setSectionSongs.setSectionId))
    .where(eq(setSections.setId, e2eIds.setId))
    .orderBy(asc(setSections.position), asc(setSectionSongs.position));

/** Every section, song and number in the order the page shows them. */
const expectOnScreen = async (page: Page, setList: SetList) => {
  await expect(
    page.getByTestId("set-section-card").getByRole("heading"),
  ).toHaveText(Object.keys(setList));
  const total = Object.values(setList).flat().length;
  await expect(page.getByText(`${total} songs`, { exact: true })).toBeVisible();
  let number = 1;
  for (const [sectionName, songs] of Object.entries(setList)) {
    await expect(
      getSectionCard(page, sectionName).getByTestId("song-content"),
    ).toHaveText(
      songs.map((song) => new RegExp(`^${number++}\\..*${song.name}`)),
    );
  }
};

/** Positions count from zero in each section, with no gaps or repeats. */
const expectStored = async (setList: SetList) => {
  expect(await findStoredSongs()).toEqual(
    Object.entries(setList).flatMap(([sectionName, songs]) =>
      songs.map((song, position) => ({
        setSectionId: sectionIds[sectionName as keyof SetList],
        songId: song.id,
        position,
      })),
    ),
  );
};

const expectSetList = async (page: Page, setList: SetList) => {
  await expectOnScreen(page, setList);
  await expectStored(setList);
};

/** Checks the screen now and after a reload, and what was stored. */
const expectPersisted = async (page: Page, setList: SetList) => {
  await expectOnScreen(page, setList);
  await page.reload();
  await expectSetList(page, setList);
};

const openSongMenu = async (
  page: Page,
  sectionName: string,
  songName: string,
) => {
  await getSectionCard(page, sectionName)
    .getByTestId("song-item")
    .filter({ hasText: songName })
    .getByRole("button", { name: "Open actions menu" })
    .click();
};

const getAction = (page: Page, action: string) =>
  page.getByRole("menuitem", { name: `${action} action`, exact: true });

const chooseSongAction = async (
  page: Page,
  sectionName: string,
  songName: string,
  action: string,
) => {
  await openSongMenu(page, sectionName, songName);
  await getAction(page, action).click();
};

type Choice = "offered" | "disabled" | "absent";

/** Opens a song's menu and checks each way the song could be moved. */
const expectChoices = async (
  page: Page,
  sectionName: string,
  songName: string,
  choices: Record<string, Choice>,
  capture: (label: string) => Promise<void>,
) => {
  await openSongMenu(page, sectionName, songName);
  // Proves the menu is open before anything is reported as absent.
  await expect(getAction(page, "Replace song")).toBeVisible();
  for (const [action, choice] of Object.entries(choices)) {
    const item = getAction(page, action);
    if (choice === "absent") {
      await expect(item, `${action} for ${songName}`).toHaveCount(0);
    } else if (choice === "disabled") {
      await expect(item, `${action} for ${songName}`).toBeDisabled();
    } else {
      await expect(item, `${action} for ${songName}`).toBeEnabled();
    }
  }
  await capture(`menu for ${songName}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
};

test.beforeEach(async ({ page }) => {
  await addSongsToFirstSection();
  await page.goto(paths.set());
  await expectSetList(page, startingSetList);
});

test("the menu offers the moves a song can make within its section", async ({
  page,
  proof,
}) => {
  const choices = (
    sectionName: string,
    song: string,
    up: Choice,
    down: Choice,
  ) =>
    expectChoices(
      page,
      sectionName,
      song,
      { "Move up": up, "Move down": down },
      proof.capture,
    );

  await proof.check("set-song-order-choices", async () => {
    await choices(fullBand, opener.name, "disabled", "offered");
    await choices(fullBand, middle.name, "offered", "offered");
    await choices(fullBand, closer.name, "offered", "disabled");
    await choices(prayer, prayerSong.name, "absent", "absent");
  });
});

test("the menu offers the sections a song can move to", async ({
  page,
  proof,
}) => {
  const choices = (
    sectionName: string,
    song: string,
    previous: Choice,
    next: Choice,
  ) =>
    expectChoices(
      page,
      sectionName,
      song,
      { "Move to previous section": previous, "Move to next section": next },
      proof.capture,
    );

  await proof.check("set-song-section-choices", async () => {
    await choices(fullBand, opener.name, "disabled", "offered");
    await choices(prayer, prayerSong.name, "offered", "offered");
    await choices(songDetailMobile, mobileSong.name, "offered", "disabled");
  });
});

test("a song can be reordered within its section", async ({ page, proof }) => {
  await proof.check("set-song-reorder", async () => {
    await chooseSongAction(page, fullBand, closer.name, "Move up");
    await expect(page.getByText("Moved song up")).toBeVisible();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [opener, closer, middle],
    });
  });
});

test("a song can be moved to the next section", async ({ page, proof }) => {
  await proof.check("set-song-move", async () => {
    // A middle song, so that the songs after it have to close the gap.
    await chooseSongAction(page, fullBand, middle.name, "Move to next section");
    await expect(
      page.getByText("Song moved to the next section"),
    ).toBeVisible();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [opener, closer],
      [prayer]: [prayerSong, middle],
    });
    await getSectionCard(page, prayer)
      .getByText(middle.name)
      .scrollIntoViewIfNeeded();
  });
});

test("removing a song from a section can be cancelled or confirmed", async ({
  page,
  proof,
}) => {
  const dialog = page.getByRole("alertdialog", {
    name: `Remove "${middle.name}" from the ${fullBand} section?`,
  });
  const askToRemove = () =>
    chooseSongAction(page, fullBand, middle.name, "Remove from section");

  await proof.check("set-song-remove-cancel", async () => {
    await askToRemove();
    await expect(dialog).toBeVisible();
    await proof.capture("confirmation");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPersisted(page, startingSetList);
  });

  await proof.check("set-song-remove", async () => {
    await askToRemove();
    await dialog.getByRole("button", { name: "Remove song" }).click();
    await expect(page.getByText("Song removed")).toBeVisible();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [opener, closer],
    });
  });
});
