import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { asc, eq } from "drizzle-orm";

import { db } from "@server/db";
import { sets, setSections, setSectionSongs, songs } from "@server/db/schema";

import { getSectionCard, getSongKey, paths } from "./app";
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

/** In no set, and its preferred key differs from every key used here. */
const replacement = toSong(
  e2eIds.addSongToSetFromSongDetailMobileSongId,
  e2eData.songs.addSongToSetFromSongDetailMobile,
);
/** What the middle song has in this set, unlike either song's own values. */
const middleEntry = {
  key: "e" as const,
  notes: "Verify: hold the last chord.",
};
const editedEntry = {
  key: "d" as const,
  notes: "Verify: start with the piano alone.",
};

const setSectionIds: string[] = Object.values(sectionIds);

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
      ...(song === middle ? middleEntry : { key: "a" as const }),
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

/** Whole rows, to show what a change left alone. */
const findRows = async () => ({
  entries: await db
    .select()
    .from(setSectionSongs)
    .orderBy(asc(setSectionSongs.id)),
  songs: await db.select().from(songs).orderBy(asc(songs.id)),
});

type Rows = Awaited<ReturnType<typeof findRows>>;
type Entry = Rows["entries"][number];

/** One entry in the set changed as given. No other entry or song did. */
const expectOnlyChanged = async (
  before: Rows,
  songId: string,
  changes: Partial<Entry>,
) => {
  const isTarget = (entry: Entry) =>
    entry.songId === songId && setSectionIds.includes(entry.setSectionId);
  const target = before.entries.find(isTarget)!;
  // The changed row may get a new timestamp.
  const comparable = (entry: Entry) =>
    entry.id === target.id ? { ...entry, updatedAt: null } : entry;
  const after = await findRows();
  expect(after.entries.map(comparable)).toEqual(
    before.entries.map((entry) =>
      comparable(entry.id === target.id ? { ...entry, ...changes } : entry),
    ),
  );
  expect(after.songs).toEqual(before.songs);
};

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

const expectKeyAndNotes = async (
  page: Page,
  sectionName: string,
  songName: string,
  { key, notes }: { key: string; notes: string },
) => {
  const row = getSectionCard(page, sectionName)
    .getByTestId("song-content")
    .filter({ hasText: songName });
  await expect(getSongKey(row, key.toUpperCase())).toBeVisible();
  await expect(row).toContainText(notes);
  await row.scrollIntoViewIfNeeded();
};

/** Opens a song's editor. Only one is open, so its section finds the fields. */
const openSongEditor = async (
  page: Page,
  sectionName: string,
  songName: string,
) => {
  await chooseSongAction(page, sectionName, songName, "Edit song");
  const card = getSectionCard(page, sectionName);
  return {
    // The key dropdown has no accessible name. It is the only one here.
    key: card.getByRole("combobox"),
    notes: card.getByRole("textbox", { name: "Song notes" }),
    save: card.getByRole("button", { name: "Save" }),
    cancel: card.getByRole("button", { name: "Cancel" }),
  };
};

type SongEditor = Awaited<ReturnType<typeof openSongEditor>>;

const chooseKey = async (page: Page, editor: SongEditor, key: string) => {
  await editor.key.click();
  await page
    .getByRole("option", { name: key.toUpperCase(), exact: true })
    .click();
};

/** Changes the key and notes without saving. */
const draftSongEdit = async (page: Page, editor: SongEditor) => {
  await chooseKey(page, editor, editedEntry.key);
  await editor.notes.fill(editedEntry.notes);
};

/** Keeps matching requests from reaching the app until released. */
const holdRequests = async (page: Page, url: RegExp) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await released;
    await route.continue();
  });
  return { release };
};

/** Picks a song to replace another with, and stops at the confirmation. */
const pickReplacement = async (
  page: Page,
  songName: string,
  replacementName: string,
) => {
  await chooseSongAction(page, fullBand, songName, "Replace song");
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Search songs or tags").fill(replacementName);
  await dialog.getByText(replacementName, { exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Replace song" }),
  ).toBeVisible();
  return dialog;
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

test("a song can be moved down within its section", async ({ page, proof }) => {
  await proof.check("set-song-move-down", async () => {
    await chooseSongAction(page, fullBand, opener.name, "Move down");
    await expect(page.getByText("Moved song down")).toBeVisible();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [middle, opener, closer],
    });
  });
});

test("a song can be moved to the previous section", async ({ page, proof }) => {
  await proof.check("set-song-move-previous", async () => {
    await chooseSongAction(
      page,
      prayer,
      prayerSong.name,
      "Move to previous section",
    );
    await expect(
      page.getByText("Song moved to the previous section"),
    ).toBeVisible();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [opener, middle, closer, prayerSong],
      [prayer]: [],
    });
  });
});

test("a song's page can be opened from the set", async ({ page, proof }) => {
  await proof.check("set-song-view", async () => {
    // Not the first song, so that opening the wrong one would show.
    await chooseSongAction(page, prayer, prayerSong.name, "View song details");
    await expect(page).toHaveURL(new RegExp(`${paths.song(prayerSong.id)}$`));
    const heading = page.getByRole("heading", {
      level: 1,
      name: prayerSong.name,
    });
    await expect(heading).toBeVisible();
    await expect(
      page.getByRole("button", { name: e2eData.songs.second.notes }),
    ).toBeVisible();
    // The page can open partway down, so bring the song's name into view.
    await heading.scrollIntoViewIfNeeded();
  });
});

test("a song's edit can be cancelled", async ({ page, proof }) => {
  const original = { key: "g", notes: e2eData.songs.first.setNotes };

  await proof.check("set-song-edit-cancel", async () => {
    const before = await findRows();
    const editor = await openSongEditor(page, fullBand, opener.name);
    await draftSongEdit(page, editor);
    await proof.capture("draft");
    await editor.cancel.click();
    await expectKeyAndNotes(page, fullBand, opener.name, original);
    // The draft must not come back when the editor is opened again.
    await openSongEditor(page, fullBand, opener.name);
    await expect(editor.key).toHaveText(original.key.toUpperCase());
    await expect(editor.notes).toHaveValue(original.notes);
    await expect(editor.save).toBeDisabled();
    await editor.cancel.click();
    await page.reload();
    await expectKeyAndNotes(page, fullBand, opener.name, original);
    await expectSetList(page, startingSetList);
    expect(await findRows()).toEqual(before);
  });
});

test("an unchanged song cannot be saved", async ({ page, proof }) => {
  await proof.check("set-song-edit-unchanged", async () => {
    const editor = await openSongEditor(page, fullBand, opener.name);
    await expect(editor.notes).toHaveValue(e2eData.songs.first.setNotes);
    await expect(editor.save).toBeDisabled();
  });
});

test("a song's key and notes can be changed for one set", async ({
  page,
  proof,
}) => {
  // The same song in another set, which the edit must leave alone.
  const [otherSet] = await db
    .insert(sets)
    .values({
      eventTypeId: e2eIds.eventTypeId,
      date: "2099-07-04",
      organizationId: e2eIds.organizationId,
      isArchived: false,
    })
    .returning();
  const [otherSection] = await db
    .insert(setSections)
    .values({
      setId: otherSet!.id,
      position: 0,
      sectionTypeId: e2eIds.fullBandSectionTypeId,
      organizationId: e2eIds.organizationId,
    })
    .returning();
  await db.insert(setSectionSongs).values({
    setSectionId: otherSection!.id,
    songId: opener.id,
    position: 0,
    key: "g",
    organizationId: e2eIds.organizationId,
  });

  await proof.check("set-song-edit", async () => {
    const before = await findRows();
    const editor = await openSongEditor(page, fullBand, opener.name);
    await draftSongEdit(page, editor);
    await proof.capture("draft");
    await editor.save.click();
    await expect(page.getByText("Updated song")).toBeVisible();
    await expectKeyAndNotes(page, fullBand, opener.name, editedEntry);
    await page.reload();
    await expectKeyAndNotes(page, fullBand, opener.name, editedEntry);
    await expectSetList(page, startingSetList);
    await expectOnlyChanged(before, opener.id, editedEntry);
    await proof.capture("set after reload");

    await page.goto(paths.song(opener.id));
    await expect(page.getByRole("definition").getByRole("combobox")).toHaveText(
      "G",
    );
    await expect(
      page.getByRole("button", { name: e2eData.songs.first.notes }),
    ).toBeVisible();
    await expect(page.getByText(editedEntry.notes)).toHaveCount(0);
  });
});

test("a song can be edited again without reloading", async ({
  page,
  proof,
}) => {
  const savedKey = {
    key: editedEntry.key,
    notes: e2eData.songs.first.setNotes,
  };

  await proof.check("set-song-edit-again", async () => {
    const before = await findRows();
    const editor = await openSongEditor(page, fullBand, opener.name);
    await chooseKey(page, editor, savedKey.key);
    await editor.save.click();
    await expect(page.getByText("Updated song")).toBeVisible();
    await expectKeyAndNotes(page, fullBand, opener.name, savedKey);

    await openSongEditor(page, fullBand, opener.name);
    await expect(editor.key).toHaveText(savedKey.key.toUpperCase());
    await expect(editor.notes).toHaveValue(savedKey.notes);
    await expect(editor.save).toBeDisabled();
    await proof.capture("reopened after saving");
    await editor.cancel.click();

    await openSongEditor(page, fullBand, opener.name);
    await editor.notes.fill(editedEntry.notes);
    await editor.save.click();
    await expectKeyAndNotes(page, fullBand, opener.name, editedEntry);
    await expectOnlyChanged(before, opener.id, editedEntry);
    await page.reload();
    await expectKeyAndNotes(page, fullBand, opener.name, editedEntry);
  });
});

test("a song's editor waits for a save and then shows it", async ({
  page,
  proof,
}) => {
  await proof.check("set-song-edit-saving", async () => {
    const before = await findRows();
    const save = await holdRequests(page, /setSectionSong\.updateDetails/);
    const editor = await openSongEditor(page, fullBand, opener.name);
    await draftSongEdit(page, editor);
    await editor.save.click();

    await openSongMenu(page, fullBand, opener.name);
    await expect(getAction(page, "Edit song")).toBeDisabled();
    await proof.capture("menu while saving");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();

    // Collapsing the section takes the song off the page until it is expanded.
    const card = getSectionCard(page, fullBand);
    await card
      .getByRole("button", { name: `Collapse ${fullBand} section` })
      .click();
    await expect(card.getByTestId("song-item")).toHaveCount(0);
    await card
      .getByRole("button", { name: `Expand ${fullBand} section` })
      .click();
    await openSongMenu(page, fullBand, opener.name);
    await expect(getAction(page, "Edit song")).toBeDisabled();
    await proof.capture("menu after collapsing the section");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();

    // Held so that the set on screen cannot have been fetched again.
    const refetch = await holdRequests(page, /set\.get[?,]/);
    save.release();
    await expect(page.getByText("Updated song")).toBeVisible();
    await openSongEditor(page, fullBand, opener.name);
    await expect(editor.key).toHaveText(editedEntry.key.toUpperCase());
    await expect(editor.notes).toHaveValue(editedEntry.notes);
    await expect(editor.save).toBeDisabled();
    await proof.capture("reopened before the set is fetched again");
    await editor.cancel.click();
    refetch.release();
    await expectOnlyChanged(before, opener.id, editedEntry);
  });
});

test("a song's notes for a set can be cleared", async ({ page, proof }) => {
  const { setNotes } = e2eData.songs.first;

  await proof.check("set-song-edit-clear-notes", async () => {
    const before = await findRows();
    const editor = await openSongEditor(page, fullBand, opener.name);
    await editor.notes.fill("");
    await editor.save.click();
    await expect(page.getByText("Updated song")).toBeVisible();
    await expect(page.getByText(setNotes)).toHaveCount(0);
    await page.reload();
    await expectSetList(page, startingSetList);
    await expect(page.getByText(setNotes)).toHaveCount(0);
    await expectOnlyChanged(before, opener.id, { notes: "" });
  });
});

test("replacing a song can be cancelled", async ({ page, proof }) => {
  await proof.check("set-song-replace-cancel", async () => {
    const before = await findRows();
    const dialog = await pickReplacement(page, middle.name, replacement.name);
    await proof.capture("confirmation");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPersisted(page, startingSetList);
    expect(await findRows()).toEqual(before);
  });
});

test("a song cannot be replaced with itself", async ({ page, proof }) => {
  await proof.check("set-song-replace-same", async () => {
    const before = await findRows();
    const dialog = await pickReplacement(page, middle.name, middle.name);
    await dialog.getByRole("button", { name: "Replace song" }).click();
    await expect(
      page.getByText("Cannot replace a song with itself"),
    ).toBeVisible();
    await proof.capture("error");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPersisted(page, startingSetList);
    expect(await findRows()).toEqual(before);
  });
});

test("a song can be replaced with another", async ({ page, proof }) => {
  await proof.check("set-song-replace", async () => {
    const before = await findRows();
    // The middle song, so that a new song added at either end would show.
    const dialog = await pickReplacement(page, middle.name, replacement.name);
    await dialog.getByRole("button", { name: "Replace song" }).click();
    await expect(page.getByText("Song replaced")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expectPersisted(page, {
      ...startingSetList,
      [fullBand]: [opener, replacement, closer],
    });
    // The new song takes over what the old one had in this set.
    await expectKeyAndNotes(page, fullBand, replacement.name, middleEntry);
    await expectOnlyChanged(before, middle.id, { songId: replacement.id });
  });
});
