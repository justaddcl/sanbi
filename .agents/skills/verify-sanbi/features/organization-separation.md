# Organization separation

A user sees and changes only the sets and songs of their own organization. Links, lists, search and direct requests never reveal or change another organization's. A user's own record and membership are answered only for that user.

## Sub-features

- `other-dashboard-link` shows an error and nothing else for another organization's dashboard.
- `other-set-link` shows an error for another organization's set, under either organization's address.
- `other-song-link` shows nothing of another organization's song, under either organization's address.
- `other-not-listed` leaves another organization's sets and songs out of the dashboard and search.
- `other-read` refuses every request to read another organization's sets and songs.
- `other-user-read` answers a request for a user record or membership only when it is the signed-in user's own.
- `other-set-change` refuses every member request to change another organization's set, which is unchanged when opened.
- `other-set-reorder` keeps another organization's song order when its songs are named in the user's own reorder.
- `other-song-change` refuses every member request to change another organization's song, which is unchanged when opened.
- `other-borrow` refuses to use another organization's songs, section types or tags in the user's own sets and songs.
- `other-admin-actions` refuses to let an admin archive, restore or delete another organization's sets and songs.
- `other-join` gives a user no way to join or delete another organization.

## How to get to it (user POV)

- Open a link that someone in another organization shared.
- Change the organization, set or song ID in the address.
- Search for a song that only another organization has.
- Send a request to the API that no screen would send.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The seed has a second organization, `E2E Riverside`, with its own admin, sets, songs, tag and resource. The signed-in user does not belong to it.
- The user is a member, except in `other-admin-actions`, where they are an admin.

Run `pnpm verify:sanbi check organization-separation`. It performs these steps.

- **Open their links.** Go to their dashboard and set. `Something went wrong` appears. Their song's address leads back to the user's own dashboard.
- **Mix the address.** Open their set and song under the user's own organization ID. Nothing of theirs appears.
- **Search.** Search for `E2E`, then for their song by name. Only the user's own songs appear.
- **Send requests.** `createApi(page)` calls the API with the page's sign-in. Each request is sent with the user's own organization ID and their record IDs, then with their organization ID. The API refuses with the expected code.
- **Ask by user.** `/` leads to the user's own dashboard. The API is asked for the signed-in user's record and membership, which it returns. It is then asked for the `E2E Riverside` admin and for a user who does not exist, and refuses each with `FORBIDDEN`.
- **Confirm nothing changed.** Every row of their organization is compared before and after. Then the user is moved into that organization in the database, and the set or song is opened to show it as it was.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- Requests sent with `createApi` do not appear in the console, so the screenshot shows the result, not the attempt.
- Add new set or song requests to the lists in the journey. Nothing finds them for you.
- Every seeded name in the other organization contains `Riverside`, so one search of the page finds any leak.
- `other-join` sends requests that the API does not have. If one is added, such as for invites, give it its own check of who may join.
