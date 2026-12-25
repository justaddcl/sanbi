# Create a set

A user can plan a new set from the `New` button, with a date, an event type and optional notes, and lands on the new set's page. The same form is offered while adding a song to a set.

## Sub-features

- `create-set-open` opens the set form from the home page with the date, event type and notes empty.
- `create-set-required` keeps `Create set` disabled until there is both a date and an event type. Notes are optional.
- `create-set-save` creates the set and opens its page with the date, event type and notes.
- `create-set-stored` keeps the date, event type and notes after a reload, and stores one active set with no sections.
- `create-set-listed` lists the new set on the home page, which opens it again.
- `create-set-no-notes` creates a set with no notes.
- `create-set-cancel` creates nothing when a filled form is dismissed.
- `create-set-reopen` opens an empty form after it was closed, or after switching to `New song` and back.
- `create-set-once` sends one request and stores one set, however often it is sent while saving.
- `create-set-close-saving` still creates and opens the set when the dialog is closed while saving.
- `create-set-rejected` says why the server refused, keeps what was entered, and saves once it is corrected.
- `create-set-refused` refuses another organization's ID or event type, and an event type that does not exist.
- `create-set-from-song` creates a set from a song's `Add to a set` dialog and moves on to its sections, which show the new set's date and event type and no sections.
- `create-set-member` lets a member create a set.

## How to get to it (user POV)

- On desktop, choose `New` in the sidebar. The dialog opens on `New Set`.
- On mobile, choose `Open mobile navigation`, then `New`.
- Choose `Add to a set` on a song's page, or in a song's actions in global search, then `Create set`.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The seed has one event type, `E2E Sunday Gathering`, and one set on June 6, 2099.
- `create-set-rejected` adds a second event type, and removes it after the form has chosen it.
- `create-set-member` uses `test.use({ role: "member" })`.

Run `pnpm verify:sanbi check create-set`. It performs these steps.

- **Open the form.** On mobile choose `page.getByRole("button", { name: "Open mobile navigation" })` first. Choose `page.getByRole("button", { name: "New", exact: true })` and the `New Set` tab. The dialog shows a `Pick a date` button, a `Select event type` combobox, an empty `Set notes` textbox and a disabled `Create set` button.
- **Fill the required fields.** Choose the date button, then `Go to the Next Month`, then the 15th. `Create set` is still disabled. Choose `E2E Sunday Gathering` in the combobox. The button becomes enabled, and `Clear date` disables it again.
- **Save.** Fill `Set notes` and choose `Create set`. `Set was created` appears, and the address changes to the new set, whose headings read the date and event type.
- **Confirm it was stored.** `page.reload()` shows the same, and the database has one new set. `Home` lists it in a link named `Open E2E Sunday Gathering set`.
- **Cancel.** Fill the form and press Escape. Fill it again, then choose `Close` on desktop or tap above the drawer on mobile. No set is stored.
- **Send it twice.** With the request held, double-click `Create set`, click it again and press Enter. One request is sent.
- **Be refused.** Choose `Create set` after the chosen event type is gone. `Could not create set: Could not find event type` appears and the form keeps the date, event type and notes.
- **Send requests.** `createApi(page)` sends `set.create` with other IDs. Each is refused, then the same request with the user's own IDs succeeds.
- **Create from a song.** On the song's page choose `Add to a set`, then `Create set`. `Go back` creates nothing. Submitting the form leads to `Which section?`, which shows the new set's date and event type, `0 sections` and `Add a section`.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The date is the 15th of the month after the one the calendar opens on, so it is in the future on any day it runs.
- The set is created in the user's first organization, whatever organization the URL names.
- The seeded set has the same event type as the new one, so find the new one on the home page by its address.
- [Duplicate a set](duplicate-set.md) covers the other way to make a set.
- West of UTC the form and the set's page show the day before the one chosen. This is a bug in the app. The journey runs in the machine's time zone, so it only passes at UTC or east of it, and no check covers other zones.
- A newly created team has no event types and the app has no screen that adds one, so its `Create set` can never be enabled.
- Not mapped, so no report covers them:
  - Past dates, which the calendar accepts. No rule says whether it should.
  - The calendar's quick date choices. Their offsets have unit tests.
  - A team with no event types, described above, and event types that fail to load.
  - A signed-out request to create a set.
  - A save that fails without an answer from the server, such as a lost connection.
  - `Create set` from a song's actions in global search, which opens the same dialog as the song's page.
  - A signed-in user with no organization, who has no `New` button.
  - Requests with values the form cannot produce, such as a date that is not a date.
