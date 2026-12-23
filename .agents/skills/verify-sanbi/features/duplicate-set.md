# Duplicate a set

A user can copy a set to a new date from its actions menu. The copy has the source's sections and songs, with their keys and notes, and its own date, event type and set notes. The source stays as it was.

## Sub-features

- `duplicate-set-form` opens from the set's menu with the date, event type and notes empty, and lists the source's sections and songs.
- `duplicate-set-required` keeps `Duplicate set` disabled until both a date and an event type are chosen.
- `duplicate-set-cancel` creates nothing when a filled form is cancelled or dismissed, and opens empty again.
- `duplicate-set-create` creates one set, which cannot be sent twice, and opens it with the chosen date, event type and notes.
- `duplicate-set-content` shows the source's sections and songs in order, with keys and notes, which survive a reload.
- `duplicate-set-stored` stores new sections and song rows that match the source's.
- `duplicate-set-source` leaves the source set and everything stored for it unchanged.
- `duplicate-set-no-notes` gives a copy with empty notes none, rather than the source's.
- `duplicate-set-member` lets a member duplicate a set.

## How to get to it (user POV)

- Open a set, choose the actions menu beside its date, and choose `Duplicate set`.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The journey adds two songs to the seeded set's `E2E Full Band` section, swaps that section with `E2E Prayer`, and adds a second event type, `E2E Midweek Copy`.
- `duplicate-set-member` uses `test.use({ role: "member" })`.

Run `pnpm verify:sanbi check duplicate-set`. It performs these steps.

- **Open the form.** Choose the first `Open actions menu`, then the menu item `Duplicate set action`. The dialog named `Duplicate set` shows a `Pick a date` button, a `Select event type` combobox, an empty `Set notes` textbox and a disabled `Duplicate set` button.
- **See the songs.** On desktop the songs are listed already. On mobile choose `Songs` first.
- **Pick a date.** Choose the date button, then `Go to the Next Month`, then the 15th. The button reads the chosen date, and `Clear date` empties it.
- **Pick an event type.** Choose the combobox and the option `E2E Midweek Copy`.
- **Cancel.** Fill the form and choose `Cancel`, then fill it again and press Escape. No set, section or song is stored, and the form opens empty.
- **Submit.** Choose `Duplicate set`. It is disabled while the request is held. `Set duplicated!` appears, the address changes to a new set ID and the heading reads the chosen date.
- **Compare.** Every section and song row on the copy reads the same as on the source, before and after `page.reload()`.
- **Confirm it was stored.** The database has one new set. Its sections and songs match the source's by position, type, song, key and notes, under new IDs. The source's rows are unchanged.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The dialog's song list puts a `form` for each song inside the duplicate form. React logs `<form> cannot contain a nested <form>`, so the report is `FAILED` even when every check passes. Fix the app, not the journey.
- The seed has one song in each section and stores sections and songs in the order it shows them, so a copy that lost positions would still look right. The journey's extra songs are stored last one first, and two sections swap places. The shared seed is unchanged.
- One added song has no notes, and each song in the section has a different key.
- The seed has one event type, so the journey adds another to tell the chosen one from the source's.
- The date is the 15th of the month after the one the calendar opens on, so it is in the future on any day it runs.
- The source and the copy look alike. Wait for the address to change before reading the copy.
- [Organization separation](organization-separation.md) covers duplicating another organization's set.
- Not mapped, so no report covers them: the calendar's quick date choices, a set with no sections or songs, duplicating an archived set, and a request the server rejects.
