# Create a song

A user can add a song to the organization's library with a name, a preferred key and optional notes, and lands on the new song's page.

## Sub-features

- `create-song-open` opens the song form from the navigation.
- `create-song-required` keeps `Create song` disabled until there is a name and a key.
- `create-song-save` creates the song and opens its page with the key and notes.
- `create-song-stored` stores one song, which search can find and open.
- `create-song-cancel` creates nothing when the form is dismissed.

## How to get to it (user POV)

- On desktop, choose `New` in the sidebar, then the `New song` tab.
- On mobile, choose `Open mobile navigation`, then `New`, then the `New song` tab.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- No song is named `Verify Morning Hymn`.

Run `pnpm verify:sanbi check create-song`. It performs these steps.

- **Open the form.** On mobile choose `page.getByRole("button", { name: "Open mobile navigation" })` first. Then choose `page.getByRole("button", { name: "New", exact: true })` and `page.getByRole("tab", { name: "New song" })`. The `Song name *` field appears.
- **Fill the required fields.** Fill `Song name *`. `Create song` is still disabled. Choose `D` in `Preferred key *`. The button becomes enabled.
- **Save.** Fill `Song notes` and choose `Create song`. The URL becomes the new song's page, which shows the name, key and notes.
- **Confirm it was stored.** The database has exactly one matching song. From the dashboard, find it with `Open global search` and open it.
- **Cancel.** Open the form, type a name, and press Escape. The dialog closes and no song is stored.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The dialog opens on `New Set`. Choose the `New song` tab every time.
- `New` is in the page but hidden at 390 px until the mobile navigation is open.
- The song is created in the user's first organization, whatever organization the URL names.
