import { e2eData, e2eIds } from "@testUtils/e2e/fixtures";
import { eq } from "drizzle-orm";

import { db } from "@server/db";
import {
  organizationMemberships,
  organizations,
  songs,
} from "@server/db/schema";

import { openNewSongForm } from "./app";
import { expect, type Page, test } from "./proof";

const team = { name: "Verify Lakeside", slug: "verify-lakeside" };
const songName = "Verify First Song";

const findMembers = () =>
  db
    .select({
      organizationId: organizations.id,
      userId: organizationMemberships.userId,
      role: organizationMemberships.permissionType,
    })
    .from(organizations)
    .leftJoin(
      organizationMemberships,
      eq(organizationMemberships.organizationId, organizations.id),
    )
    .where(eq(organizations.slug, team.slug));

const getSubmit = (page: Page) =>
  page.getByRole("button", { name: "Create team" });

const fillForm = async (page: Page, { name, slug } = team) => {
  await page.getByLabel("Team name *").fill(name);
  await page.getByLabel("Team URL *").fill(slug);
  await page.getByLabel("Team URL *").blur();
};

test.beforeEach(async () => {
  // Someone who has just signed up has no team yet.
  await db
    .delete(organizationMemberships)
    .where(eq(organizationMemberships.organizationId, e2eIds.organizationId));
});

test("a new user creates a team and owns it", async ({ page, proof }) => {
  await proof.check("create-team-open", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/create-team$/);
    await expect(page.getByLabel("Team name *")).toBeVisible();
  });

  await proof.check("create-team-required", async () => {
    await expect(getSubmit(page)).toBeDisabled();
    await fillForm(page, { name: "V", slug: team.slug });
    await expect(
      page.getByText("Team name must be at least 2 characters"),
    ).toBeVisible();
    await expect(getSubmit(page)).toBeDisabled();
  });

  await proof.check("create-team-save", async () => {
    await fillForm(page);
    await proof.capture("filled form");
    // Holds the request, to show that it cannot be sent twice.
    let sendRequest: (() => void) | undefined;
    const held = new Promise<void>((resolve) => (sendRequest = resolve));
    await page.route(/organization\.create/, async (route) => {
      await held;
      await route.continue();
    });
    await getSubmit(page).click();
    await expect(getSubmit(page)).toBeDisabled();
    sendRequest?.();
    await expect(
      page.getByRole("heading", { name: "Upcoming sets" }),
    ).toBeVisible({ timeout: 30_000 });
    const members = await findMembers();
    expect(members).toEqual([
      {
        organizationId: expect.any(String) as unknown,
        userId: process.env.E2E_CLERK_USER_ID,
        role: "owner",
      },
    ]);
    await expect(page).toHaveURL(new RegExp(`/${members[0]!.organizationId}$`));
  });

  await proof.check("create-team-owner", async () => {
    const dialog = await openNewSongForm(page, proof.viewport === "mobile");
    await dialog.getByLabel("Song name *").fill(songName);
    await dialog.getByLabel("Preferred key *").click();
    await page.getByRole("option", { name: "D", exact: true }).click();
    await dialog.getByRole("button", { name: "Create song" }).click();
    await expect(page.getByRole("heading", { name: songName })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Open actions menu" }).click();
    await proof.capture("menu");
    await page
      .getByRole("menuitem", { name: "Archive action", exact: true })
      .click();
    await expect(page.getByText("Song has been archived")).toBeVisible();
    expect(
      await db
        .select({ isArchived: songs.isArchived })
        .from(songs)
        .where(eq(songs.name, songName)),
    ).toEqual([{ isArchived: true }]);
  });
});

test("a name that is taken creates no team", async ({ page, proof }) => {
  await proof.check("create-team-taken", async () => {
    await page.goto("/create-team");
    await fillForm(page, {
      name: e2eData.organization.name,
      slug: team.slug,
    });
    await proof.expectRefusal(
      "organization.create",
      async () => {
        const refused = page.waitForResponse(
          (response) =>
            response.url().includes("organization.create") &&
            response.status() === 400,
        );
        await getSubmit(page).click();
        await refused;
        // The form shows no message, so this is the sign that it has handled
        // the refusal and the browser has reported its errors.
        await expect(getSubmit(page)).toBeEnabled();
      },
      400,
    );
    await expect(getSubmit(page)).toBeVisible();
    expect(await findMembers()).toEqual([]);
  });
});
