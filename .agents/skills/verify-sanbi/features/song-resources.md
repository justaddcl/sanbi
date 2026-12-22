# Song resources

A user can keep links to charts, recordings and videos on a song, then open, rename or unlink them.

## Sub-features

- `resource-view` shows a linked resource with its name and site, and opens it in a new tab.
- `resource-invalid-url` rejects text that is not a link.
- `resource-link` links a URL with a chosen name, which survives a reload.
- `resource-edit` renames a resource, which survives a reload.
- `resource-unlink` asks first, keeps the resource on `Cancel`, and removes it on confirmation.
- `resource-empty-state` opens the form from a song with no resources.
- `resource-suggested-name` suggests the page title as the name.

## How to get to it (user POV)

- Choose `Link resource` in the `Resources` card on a song's page. On mobile it is an icon.
- Choose `Link a resource` in the empty state of a song with no resources.
- Choose a resource's actions button to edit or unlink it.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- `E2E Anchored Hymn` has one resource named `E2E Chart`. `E2E Mercy Chorus` has none.
- The machine can reach `https://example.com/`. The server fetches it for the name and preview.

Run `pnpm verify:sanbi check song-resources`. It performs these steps.

- **View.** The `E2E Chart` list item has a link to `https://example.com/e2e-chart` with `target="_blank"`.
- **Reject bad input.** Choose `page.getByRole("button", { name: "Link resource" })` and fill `URL *` with `not a link`. The field is marked invalid and the dialog's `Link resource` button is disabled.
- **Link.** Fill `URL *` with `https://example.com/` and `Name` with `Verify Chart`, then choose `Link resource`. `Resource was linked` appears, and the link is still there after a reload.
- **Edit.** Choose `Open actions for Verify Chart`, then `Edit resource`. Change `Name` and choose `Save changes`. After a reload only the new name is shown.
- **Unlink.** Choose `Unlink resource` in the actions. `Cancel` keeps the resource. Confirming shows `Resource was unlinked`, and only `E2E Chart` is left in the database.
- **Use the empty state.** On `E2E Mercy Chorus`, choose `Link a resource`. The same form opens.
- **Accept the suggested name.** Fill only `URL *` with `https://example.com/`. `Name` becomes `Example Domain`. Link it, and the resource has that name.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The page button and the dialog's submit button are both named `Link resource`. Scope the submit button to the dialog.
- The name is suggested a moment after typing stops. Wait for the value, not a fixed time.
- `example.com` being unreachable fails `resource-suggested-name`. Check the network before blaming the app.
- Not mapped, so no report covers them: `Refresh preview`, `Don't warn me again`, and preview images.
