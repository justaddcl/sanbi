import { e2eIds } from "@testUtils/e2e/fixtures";
import { and, eq } from "drizzle-orm";

import { db } from "@server/db";
import { songs } from "@server/db/schema";

import { getSongKey, openNewSongForm, paths, searchFor } from "./app";
import { expect, test } from "./proof";

const songName = "Verify Morning Hymn";
const songNotes = "Verify: start with the chorus.";

const findSongs = () =>
  db
    .select({ preferredKey: songs.preferredKey, notes: songs.notes })
    .from(songs)
    .where(
      and(
        eq(songs.name, songName),
        eq(songs.organizationId, e2eIds.organizationId),
      ),
    );

test("a song can be created", async ({ page, proof }) => {
  await page.goto(paths.dashboard);

  await proof.check("create-song-open", async () => {
    await openNewSongForm(page, proof.viewport === "mobile");
  });

  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Create song" });

  await proof.check("create-song-required", async () => {
    await expect(submit).toBeDisabled();
    await dialog.getByLabel("Song name *").fill(songName);
    await expect(submit).toBeDisabled();
    await dialog.getByLabel("Preferred key *").click();
    await page.getByRole("option", { name: "D", exact: true }).click();
    await expect(submit).toBeEnabled();
  });

  await proof.check("create-song-save", async () => {
    await dialog.getByLabel("Song notes").fill(songNotes);
    await proof.capture("filled form");
    await submit.click();
    await expect(page).toHaveURL(new RegExp(paths.song("[0-9a-f-]{36}$")), {
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: songName })).toBeVisible();
    await expect(page.getByRole("button", { name: songNotes })).toBeVisible();
    await expect(
      getSongKey(page.getByRole("definition").first(), "D"),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  await proof.check("create-song-stored", async () => {
    expect(await findSongs()).toEqual([
      { preferredKey: "d", notes: songNotes },
    ]);
    await page.goto(paths.dashboard);
    const search = await searchFor(page, songName);
    await search.getByText(songName, { exact: true }).click();
    await expect(page.getByRole("heading", { name: songName })).toBeVisible();
    await expect(page.getByRole("button", { name: songNotes })).toBeVisible();
  });
});

test("an unfinished song is discarded", async ({ page, proof }) => {
  await proof.check("create-song-cancel", async () => {
    await page.goto(paths.dashboard);
    const dialog = await openNewSongForm(page, proof.viewport === "mobile");
    await dialog.getByLabel("Song name *").fill(songName);
    await proof.capture("draft");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await findSongs()).toEqual([]);
  });
});
