import { type Locator } from "@playwright/test";
import { e2eData, e2eIds, e2eOtherOrganization } from "@testUtils/e2e/fixtures";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { formatDate, formatFriendlyDate } from "@lib/date";
import { db } from "@server/db";
import { eventTypes, sets, setSections } from "@server/db/schema";

import { createApi, expectRefused } from "./api";
import { getDateButton, paths, pickDateNextMonth } from "./app";
import { expect, type Page, test } from "./proof";

const eventTypeName = e2eData.eventType.name;
const newNotes = () => `Verify: set notes ${randomUUID().slice(0, 8)}.`;

const readSets = () =>
  db
    .select()
    .from(sets)
    .where(eq(sets.organizationId, e2eIds.organizationId))
    .orderBy(asc(sets.id));

/** The sets that are not in the seed. */
const readNewSets = async () =>
  (await readSets()).filter(({ id }) => id !== e2eIds.setId);

const expectedRow = (date: string, notes: string | null) =>
  expect.objectContaining({
    date,
    notes,
    eventTypeId: e2eIds.eventTypeId,
    organizationId: e2eIds.organizationId,
    isArchived: false,
  });

const openNavigation = async (page: Page, isMobile: boolean) => {
  if (isMobile) {
    await page.getByRole("button", { name: "Open mobile navigation" }).click();
  }
};

/** Opens the New dialog on its set tab, from whatever page is showing. */
const openNewSetForm = async (page: Page, isMobile: boolean) => {
  await openNavigation(page, isMobile);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create new item dialog" });
  await dialog.getByRole("tab", { name: "New Set" }).click();
  await expect(getDateButton(dialog)).toBeVisible();
  return dialog;
};

const getSubmit = (form: Locator) =>
  form.getByRole("button", { name: "Create set", exact: true });
const getEventType = (form: Locator, name = "Select event type") =>
  form.getByRole("combobox", { name, exact: true });
const getNotes = (form: Locator) =>
  form.getByRole("textbox", { name: "Set notes" });

const pickEventType = async (
  page: Page,
  form: Locator,
  name: string = eventTypeName,
) => {
  await form.getByRole("combobox").click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(getEventType(form, name)).toBeVisible();
};

const fillForm = async (page: Page, form: Locator, notes: string) => {
  const date = await pickDateNextMonth(page, form);
  await pickEventType(page, form);
  await getNotes(form).fill(notes);
  return date;
};

const expectEmptyForm = async (form: Locator) => {
  await expect(getDateButton(form)).toHaveText("Pick a date");
  await expect(getEventType(form)).toBeVisible();
  await expect(getNotes(form)).toHaveValue("");
  await expect(getSubmit(form)).toBeDisabled();
};

/** Waits for the new set's own page and returns its ID. */
const expectSetOpened = async (page: Page) => {
  await expect(page).toHaveURL(new RegExp(`${paths.set("")}[0-9a-f-]{36}$`), {
    timeout: 30_000,
  });
  await expect(page.getByRole("dialog")).toBeHidden();
  return new URL(page.url()).pathname.split("/").at(-1)!;
};

const expectSetPage = async (page: Page, date: string, notes: string) => {
  await expect(
    page.getByRole("heading", { name: formatDate(date, { month: "long" }) }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: eventTypeName }),
  ).toBeVisible();
  await expect(page.getByText(notes)).toBeVisible();
};

/** Closes the dialog the way each size offers: a button, or the backdrop. */
const dismiss = async (page: Page, dialog: Locator, isMobile: boolean) => {
  if (isMobile) {
    await page.mouse.click(10, 10);
  } else {
    await dialog.getByRole("button", { name: "Close" }).click();
  }
  await expect(dialog).toBeHidden();
};

/**
 * Holds `set.create` requests until `release` is called, to show what the form
 * does while it saves.
 */
const holdCreate = async (page: Page) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  const sent: string[] = [];
  await page.route(/set\.create/, async (route) => {
    sent.push(route.request().url());
    await held;
    await route.continue();
  });
  return { sent, release: () => release?.() };
};

test("a set can be created from the home page", async ({ page, proof }) => {
  const isMobile = proof.viewport === "mobile";
  const notes = newNotes();
  let date = "";
  let setId = "";
  await page.goto(paths.dashboard);

  await proof.check("create-set-open", async () => {
    const dialog = await openNewSetForm(page, isMobile);
    await expectEmptyForm(dialog);
  });

  const dialog = page.getByRole("dialog", { name: "Create new item dialog" });

  await proof.check("create-set-required", async () => {
    await getNotes(dialog).fill(notes);
    await expect(getSubmit(dialog)).toBeDisabled();
    await pickDateNextMonth(page, dialog);
    await expect(getSubmit(dialog)).toBeDisabled();
    await proof.capture("date without event type");
    await pickEventType(page, dialog);
    await expect(getSubmit(dialog)).toBeEnabled();
    await dialog.getByRole("button", { name: "Clear date" }).click();
    await expect(getSubmit(dialog)).toBeDisabled();
    await proof.capture("event type without date");
    date = await pickDateNextMonth(page, dialog);
    await getNotes(dialog).fill("");
    await expect(getSubmit(dialog)).toBeEnabled();
    await getNotes(dialog).fill(notes);
  });

  await proof.check("create-set-save", async () => {
    await proof.capture("filled form");
    await getSubmit(dialog).click();
    await expect(page.getByText("Set was created")).toBeVisible({
      timeout: 30_000,
    });
    setId = await expectSetOpened(page);
    await expectSetPage(page, date, notes);
  });

  await proof.check("create-set-stored", async () => {
    await page.reload();
    await expectSetPage(page, date, notes);
    await proof.capture("after reload");
    const stored = await readNewSets();
    expect(stored).toEqual([expectedRow(date, notes)]);
    expect(stored[0]!.id).toBe(setId);
    expect(
      await db.select().from(setSections).where(eq(setSections.setId, setId)),
    ).toEqual([]);
  });

  await proof.check("create-set-listed", async () => {
    await openNavigation(page, isMobile);
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
    const link = page.locator(`a[href="${paths.set(setId)}"]`);
    await expect(link).toHaveAccessibleName(`Open ${eventTypeName} set`);
    await link.scrollIntoViewIfNeeded();
    await proof.capture("home list");
    await link.click({ position: { x: 8, y: 8 } });
    await expectSetPage(page, date, notes);
  });
});

test("a set can be created without notes", async ({ page, proof }) => {
  await proof.check("create-set-no-notes", async () => {
    await page.goto(paths.dashboard);
    const dialog = await openNewSetForm(page, proof.viewport === "mobile");
    const date = await pickDateNextMonth(page, dialog);
    await pickEventType(page, dialog);
    await getSubmit(dialog).click();
    await expectSetOpened(page);
    await expect(
      page.getByRole("heading", { name: eventTypeName }),
    ).toBeVisible({ timeout: 30_000 });
    expect(await readNewSets()).toEqual([expectedRow(date, null)]);
  });
});

test("a dismissed form creates nothing", async ({ page, proof }) => {
  const isMobile = proof.viewport === "mobile";
  await page.goto(paths.dashboard);
  const before = await readSets();

  await proof.check("create-set-cancel", async () => {
    let dialog = await openNewSetForm(page, isMobile);
    await fillForm(page, dialog, newNotes());
    await proof.capture("filled form");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    dialog = await openNewSetForm(page, isMobile);
    await fillForm(page, dialog, newNotes());
    await dismiss(page, dialog, isMobile);
    await expect(page).toHaveURL(new RegExp(`${paths.dashboard}$`));
    await page.reload();
    await expect(
      page.getByRole("link", { name: `Open ${eventTypeName} set` }),
    ).toHaveCount(1);
    expect(await readSets()).toEqual(before);
  });

  await proof.check("create-set-reopen", async () => {
    const dialog = await openNewSetForm(page, isMobile);
    await fillForm(page, dialog, newNotes());
    await dismiss(page, dialog, isMobile);
    await openNewSetForm(page, isMobile);
    await expectEmptyForm(dialog);
    await proof.capture("reopened");

    await fillForm(page, dialog, newNotes());
    await dialog.getByRole("tab", { name: "New song" }).click();
    await expect(dialog.getByLabel("Song name *")).toBeVisible();
    await dialog.getByRole("tab", { name: "New Set" }).click();
    await expectEmptyForm(dialog);
    expect(await readSets()).toEqual(before);
  });
});

test("a set cannot be sent twice", async ({ page, proof }) => {
  const notes = newNotes();
  await page.goto(paths.dashboard);

  await proof.check("create-set-once", async () => {
    const dialog = await openNewSetForm(page, proof.viewport === "mobile");
    const date = await fillForm(page, dialog, notes);
    const { sent, release } = await holdCreate(page);
    await getSubmit(dialog).dblclick();
    await expect(getSubmit(dialog)).toBeDisabled();
    await getSubmit(dialog).click({ force: true });
    await page.keyboard.press("Enter");
    await proof.capture("saving");
    release();
    await expectSetOpened(page);
    await expectSetPage(page, date, notes);
    expect(sent).toHaveLength(1);
    expect(await readNewSets()).toEqual([expectedRow(date, notes)]);
  });
});

test("closing while saving does not stop the save", async ({ page, proof }) => {
  const notes = newNotes();
  await page.goto(paths.dashboard);

  await proof.check("create-set-close-saving", async () => {
    const dialog = await openNewSetForm(page, proof.viewport === "mobile");
    const date = await fillForm(page, dialog, notes);
    const { release } = await holdCreate(page);
    await getSubmit(dialog).click();
    await expect(getSubmit(dialog)).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Creating set...")).toBeVisible();
    await proof.capture("closed while saving");
    release();
    await expectSetOpened(page);
    await expectSetPage(page, date, notes);
    expect(await readNewSets()).toEqual([expectedRow(date, notes)]);
  });
});

test("a refused save keeps the form for another try", async ({
  page,
  proof,
}) => {
  const notes = newNotes();
  const [removed] = await db
    .insert(eventTypes)
    .values({
      name: "Verify Removed Gathering",
      organizationId: e2eIds.organizationId,
    })
    .returning();
  await page.goto(paths.dashboard);

  await proof.check("create-set-rejected", async () => {
    const dialog = await openNewSetForm(page, proof.viewport === "mobile");
    const date = await pickDateNextMonth(page, dialog);
    const dateLabel = await getDateButton(dialog).innerText();
    await pickEventType(page, dialog, removed!.name);
    await getNotes(dialog).fill(notes);
    // Removed by someone else after the form listed it.
    await db.delete(eventTypes).where(eq(eventTypes.id, removed!.id));

    await proof.expectRefusal(
      "set.create",
      async () => {
        await getSubmit(dialog).click();
        await expect(
          page.getByText("Could not create set: Could not find event type"),
        ).toBeVisible({ timeout: 30_000 });
      },
      404,
    );
    await expect(dialog).toBeVisible();
    await expect(getNotes(dialog)).toHaveValue(notes);
    await expect(getDateButton(dialog)).toHaveText(dateLabel);
    await expect(getEventType(dialog, removed!.name)).toBeVisible();
    await expect(getSubmit(dialog)).toBeEnabled();
    expect(await readNewSets()).toEqual([]);
    await proof.capture("refused");

    await pickEventType(page, dialog);
    await getSubmit(dialog).click();
    await expectSetOpened(page);
    await expectSetPage(page, date, notes);
    expect(await readNewSets()).toEqual([expectedRow(date, notes)]);
  });
});

test("the server refuses sets the form cannot send", async ({
  page,
  proof,
}) => {
  await page.goto(paths.dashboard);

  await proof.check("create-set-refused", async () => {
    const api = createApi(page);
    const request = {
      date: e2eData.set.date,
      eventTypeId: e2eIds.eventTypeId as string,
      organizationId: e2eIds.organizationId as string,
      notes: newNotes(),
      isArchived: false,
    };
    const readAllSets = () => db.select().from(sets).orderBy(asc(sets.id));
    const before = await readAllSets();
    const send = (changes: Partial<typeof request>) => () =>
      api.set.create.mutate({ ...request, ...changes });

    await expectRefused([
      {
        name: "another organization, own event type",
        send: send({ organizationId: e2eOtherOrganization.id }),
        code: "FORBIDDEN",
      },
      {
        name: "another organization and its event type",
        send: send({
          organizationId: e2eOtherOrganization.id,
          eventTypeId: e2eOtherOrganization.eventType.id,
        }),
        code: "FORBIDDEN",
      },
      {
        name: "another organization's event type",
        send: send({ eventTypeId: e2eOtherOrganization.eventType.id }),
        code: "FORBIDDEN",
        message: "User is not authorized to use event type",
      },
      {
        name: "an event type that does not exist",
        send: send({ eventTypeId: randomUUID() }),
        code: "NOT_FOUND",
        message: "Could not find event type",
      },
    ]);
    expect(await readAllSets()).toEqual(before);

    // The same request with the user's own IDs, so a mistake cannot pass.
    await send({})();
    expect(await readNewSets()).toEqual([
      expectedRow(request.date, request.notes),
    ]);
    await page.reload();
    await expect(
      page.getByRole("link", { name: `Open ${eventTypeName} set` }),
    ).toHaveCount(2);
  });
});

test("a set can be created from a song", async ({ page, proof }) => {
  const notes = newNotes();
  const before = await readSets();
  await page.goto(paths.song(e2eIds.addSongToSetDesktopSongId));

  await proof.check("create-set-from-song", async () => {
    await page.getByRole("button", { name: "Add to a set" }).click();
    const dialog = page.getByRole("dialog");
    const openForm = async () => {
      await dialog
        .getByRole("button", { name: "Create set", exact: true })
        .first()
        .click();
      await expect(
        dialog.getByRole("heading", { name: "Create new set" }),
      ).toBeVisible();
      await expectEmptyForm(dialog);
    };

    await openForm();
    await fillForm(page, dialog, notes);
    await dialog.getByRole("button", { name: "Go back" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Add to which set?" }),
    ).toBeVisible();
    expect(await readSets()).toEqual(before);

    await openForm();
    const date = await fillForm(page, dialog, notes);
    await getSubmit(dialog).click();
    await expect(
      dialog.getByRole("heading", { name: "Which section?" }),
    ).toBeVisible({ timeout: 30_000 });
    // The step shows the set just made, which has no sections yet.
    for (const text of [
      formatFriendlyDate(date),
      eventTypeName,
      "0 sections",
      "Add a section",
    ]) {
      await expect(dialog.getByText(text, { exact: true })).toBeVisible();
    }
    await proof.capture("section step");
    const created = await readNewSets();
    expect(created).toEqual([expectedRow(date, notes)]);

    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await page.goto(paths.set(created[0]!.id));
    await expectSetPage(page, date, notes);
  });
});

test.describe("as a member", () => {
  test.use({ role: "member" });

  test("a member can create a set", async ({ page, proof }) => {
    const notes = newNotes();

    await proof.check("create-set-member", async () => {
      await page.goto(paths.dashboard);
      const dialog = await openNewSetForm(page, proof.viewport === "mobile");
      const date = await fillForm(page, dialog, notes);
      await getSubmit(dialog).click();
      await expectSetOpened(page);
      await expectSetPage(page, date, notes);
      expect(await readNewSets()).toEqual([expectedRow(date, notes)]);
    });
  });
});
