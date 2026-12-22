import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";

import { formatDate } from "@lib/date";

import { getSectionCard, getSongKey, paths } from "./app";
import { expect, test } from "./proof";

const setHeading = formatDate(e2eData.set.date, { month: "long" });

test("set detail shows the whole set", async ({ page, proof }) => {
  await proof.check("set-open-dashboard", async () => {
    await page.goto(paths.dashboard);
    const setLink = page.getByRole("link", {
      name: `Open ${e2eData.eventType.name} set`,
    });
    await expect(setLink).toBeVisible();
    await proof.capture("dashboard");
    // The song rows on the card are links of their own, so click its corner.
    await setLink.click({ position: { x: 8, y: 8 } });
    await expect(page).toHaveURL(new RegExp(`${paths.set()}$`));
    await expect(page.getByRole("heading", { name: setHeading })).toBeVisible();
  });

  await proof.check("set-content", async () => {
    await expect(
      page.getByRole("heading", { name: e2eData.eventType.name }),
    ).toBeVisible();
    await expect(page.getByText("4 songs", { exact: true })).toBeVisible();
    await expect(page.getByText(e2eData.set.notes)).toBeVisible();
    await expect(
      page.getByTestId("set-section-card").getByRole("heading"),
    ).toHaveText([
      e2eData.sectionTypes.fullBand,
      e2eData.sectionTypes.prayer,
      e2eData.sectionTypes.songDetailDesktop,
      e2eData.sectionTypes.songDetailMobile,
    ]);
    const firstSong = getSectionCard(
      page,
      e2eData.sectionTypes.fullBand,
    ).getByTestId("song-content");
    await expect(firstSong).toContainText("1.");
    await expect(getSongKey(firstSong, "G")).toBeVisible();
    await expect(firstSong).toContainText(e2eData.songs.first.name);
    await expect(firstSong).toContainText(e2eData.songs.first.setNotes);
    const secondSong = getSectionCard(
      page,
      e2eData.sectionTypes.prayer,
    ).getByTestId("song-content");
    await expect(secondSong).toContainText("2.");
    await expect(secondSong).toContainText(e2eData.songs.second.name);
  });
});

test("set detail opens from a song's play history", async ({ page, proof }) => {
  await proof.check("set-open-history", async () => {
    await page.goto(paths.song(e2eIds.firstSongId));
    const historyLink = page
      .getByRole("link")
      .filter({ hasText: e2eData.eventType.name })
      .filter({ hasText: new RegExp(e2eData.sectionTypes.fullBand, "i") });
    await historyLink.scrollIntoViewIfNeeded();
    await proof.capture("play history");
    await historyLink.click();
    await expect(page).toHaveURL(new RegExp(paths.set()));
    await expect(page.getByRole("heading", { name: setHeading })).toBeVisible();
  });
});

test("a set section collapses and expands", async ({ page, proof }) => {
  const name = e2eData.sectionTypes.fullBand;
  await proof.check("set-section-toggle", async () => {
    await page.goto(paths.set());
    const song = getSectionCard(page, name).getByText(e2eData.songs.first.name);
    await expect(song).toBeVisible();
    await page
      .getByRole("button", { name: `Collapse ${name} section` })
      .click();
    await expect(song).toBeHidden();
    await proof.capture("collapsed");
    await page.getByRole("button", { name: `Expand ${name} section` }).click();
    await expect(song).toBeVisible();
  });
});

test("set notes can be edited", async ({ page, proof }) => {
  const newNotes = "Doors open at nine. Meet by the stage.";
  await page.goto(paths.set());

  await proof.check("set-notes-cancel", async () => {
    await page.getByRole("button", { name: "Edit notes" }).click();
    await page.getByRole("textbox").fill("Discard me");
    await proof.capture("draft");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText(e2eData.set.notes)).toBeVisible();
    await expect(page.getByText("Discard me")).toBeHidden();
  });

  await proof.check("set-notes-save", async () => {
    await page.getByRole("button", { name: "Edit notes" }).click();
    await page.getByRole("textbox").fill(newNotes);
    await page.getByRole("button", { name: "Save notes" }).click();
    await expect(page.getByText("Set notes updated!")).toBeVisible();
    await proof.capture("saved");
    await page.reload();
    await expect(page.getByText(newNotes)).toBeVisible();
    await expect(page.getByText(e2eData.set.notes)).toBeHidden();
  });
});
