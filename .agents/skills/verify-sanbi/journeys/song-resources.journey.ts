import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { eq } from "drizzle-orm";

import { db } from "@server/db";
import { resources } from "@server/db/schema";

import { paths } from "./app";
import { expect, type Page, test } from "./proof";

const resource = {
  title: "Verify Chart",
  updatedTitle: "Verify Chart (new key)",
  url: "https://example.com/",
  host: "example.com",
};

const getResource = (page: Page, title: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });

const findResources = (songId: string) =>
  db
    .select({ title: resources.title, url: resources.url })
    .from(resources)
    .where(eq(resources.songId, songId));

const seededResource = {
  title: e2eData.resource.title,
  url: e2eData.resource.url,
};

test("a song's resources can be managed", async ({ page, proof }) => {
  const songId = e2eIds.firstSongId;
  await page.goto(paths.song(songId));

  await proof.check("resource-view", async () => {
    const link = getResource(page, seededResource.title).getByRole("link");
    await link.scrollIntoViewIfNeeded();
    await expect(link).toContainText(resource.host);
    await expect(link).toHaveAttribute("href", seededResource.url);
    await expect(link).toHaveAttribute("target", "_blank");
  });

  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Link resource" });

  await proof.check("resource-invalid-url", async () => {
    await page.getByRole("button", { name: "Link resource" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Link a song resource" }),
    ).toBeVisible();
    await dialog.getByLabel("URL *").fill("not a link");
    await dialog.getByLabel("URL *").blur();
    await expect(dialog.getByLabel("URL *")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(submit).toBeDisabled();
  });

  await proof.check("resource-link", async () => {
    await dialog.getByLabel("URL *").fill(resource.url);
    await dialog.getByLabel("Name").fill(resource.title);
    await expect(submit).toBeEnabled();
    await proof.capture("filled form");
    await submit.click();
    await expect(page.getByText("Resource was linked")).toBeVisible();
    await expect(dialog).toBeHidden();
    await page.reload();
    const link = getResource(page, resource.title).getByRole("link");
    await link.scrollIntoViewIfNeeded();
    await expect(link).toHaveAttribute("href", resource.url);
    expect(await findResources(songId)).toHaveLength(2);
  });

  await proof.check("resource-edit", async () => {
    await page
      .getByRole("button", { name: `Open actions for ${resource.title}` })
      .click();
    await page.getByRole("menuitem", { name: "Edit resource" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Edit resource" }),
    ).toBeVisible();
    await dialog.getByLabel("Name").fill(resource.updatedTitle);
    await proof.capture("filled form");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Resource was updated")).toBeVisible();
    await page.reload();
    const updated = getResource(page, resource.updatedTitle);
    await updated.scrollIntoViewIfNeeded();
    await expect(updated).toBeVisible();
    await expect(getResource(page, resource.title)).toBeHidden();
  });

  await proof.check("resource-unlink", async () => {
    const confirmation = page.getByRole("alertdialog");
    const openConfirmation = async () => {
      await page
        .getByRole("button", {
          name: `Open actions for ${resource.updatedTitle}`,
        })
        .click();
      await page.getByRole("menuitem", { name: "Unlink resource" }).click();
      await expect(confirmation).toBeVisible();
    };
    await openConfirmation();
    await proof.capture("confirmation");
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(getResource(page, resource.updatedTitle)).toBeVisible();

    await openConfirmation();
    await confirmation.getByRole("button", { name: "Unlink resource" }).click();
    await expect(page.getByText("Resource was unlinked")).toBeVisible();
    await expect(getResource(page, resource.updatedTitle)).toBeHidden();
    expect(await findResources(songId)).toEqual([seededResource]);
  });
});

test("the first resource can be linked from the empty state", async ({
  page,
  proof,
}) => {
  const songId = e2eIds.secondSongId;

  await proof.check("resource-empty-state", async () => {
    await page.goto(paths.song(songId));
    const emptyState = page.getByRole("heading", { name: "No resources yet" });
    await emptyState.scrollIntoViewIfNeeded();
    await proof.capture("no resources");
    await page.getByRole("button", { name: "Link a resource" }).click();
    await expect(page.getByRole("dialog").getByLabel("URL *")).toBeVisible();
  });

  await proof.check("resource-suggested-name", async () => {
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("URL *").fill(resource.url);
    await expect(dialog.getByLabel("Name")).toHaveValue("Example Domain");
    await proof.capture("suggested name");
    await dialog.getByRole("button", { name: "Link resource" }).click();
    await expect(page.getByText("Resource was linked")).toBeVisible();
    const link = getResource(page, "Example Domain").getByRole("link");
    await link.scrollIntoViewIfNeeded();
    await expect(link).toHaveAttribute("href", resource.url);
  });
});
