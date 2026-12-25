import { type Locator, type Page } from "@playwright/test";
import { e2eIds } from "@testUtils/e2e/fixtures";

import { expect } from "./proof";

export const paths = {
  dashboard: `/${e2eIds.organizationId}`,
  set: (setId: string = e2eIds.setId) =>
    `/${e2eIds.organizationId}/sets/${setId}`,
  song: (songId: string) => `/${e2eIds.organizationId}/songs/${songId}`,
};

export const getSectionCard = (page: Page, sectionName: string) =>
  page
    .getByTestId("set-section-card")
    .filter({ has: page.getByRole("heading", { name: sectionName }) });

/**
 * Finds a key by its whole text. The letter alone is also in song names, and
 * a sharp or flat sign is a separate element beside it.
 */
export const getSongKey = (root: Locator, key: string) =>
  root.getByRole("paragraph").filter({ hasText: new RegExp(`^${key}$`) });

/** Below 1025px the New button lives in the mobile navigation sheet. */
export const openNewSongForm = async (page: Page, isMobile: boolean) => {
  if (isMobile) {
    await page.getByRole("button", { name: "Open mobile navigation" }).click();
  }
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("tab", { name: "New song" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Song name *")).toBeVisible();
  return dialog;
};

export const searchFor = async (page: Page, query: string) => {
  await page.getByRole("button", { name: "Open global search" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Search songs or tags").fill(query);
  return dialog;
};

/** Finds a song in the set's picker and opens its "Add song to set" form. */
export const pickSong = async (dialog: Locator, songName: string) => {
  await dialog.getByPlaceholder("Search songs or tags").fill(songName);
  await dialog.getByText(songName, { exact: true }).click();
  await expect(
    dialog.getByRole("heading", { name: "Add song to set" }),
  ).toBeVisible();
};

/** A set form's date field, which reads the chosen date once there is one. */
export const getDateButton = (form: Locator) =>
  form.getByRole("button", { name: /^(Pick a date|\w+ \d+\w\w, \d{4})$/ });

/**
 * Picks the 15th of next month from the calendar, which is always in the future
 * and never at a month's end. Returns it as it is stored.
 */
export const pickDateNextMonth = async (page: Page, form: Locator) => {
  await getDateButton(form).click();
  const calendar = page.getByRole("grid");
  const thisMonth = await calendar.getAttribute("aria-label");
  await page.getByRole("button", { name: "Go to the Next Month" }).click();
  await expect(calendar).not.toHaveAttribute("aria-label", thisMonth!);
  const [month, year] = (await calendar.getAttribute("aria-label"))!.split(" ");
  await page
    .getByRole("button", { name: new RegExp(`${month} 15th, ${year}`) })
    .click();
  await expect(getDateButton(form)).toHaveText(`${month} 15th, ${year}`);
  return new Date(`${month} 15, ${year}`).toLocaleDateString("en-CA");
};
