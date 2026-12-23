# Create a team

Someone who has signed up but has no team is asked for a team name and URL. Creating the team makes them its owner and opens its dashboard.

## Sub-features

- `create-team-open` sends a user without a team to the team form.
- `create-team-required` keeps `Create team` disabled until the name and URL are long enough.
- `create-team-save` creates the team with the user as its only member and owner, then opens its dashboard.
- `create-team-owner` lets the new owner create a song in the team and archive it.
- `create-team-taken` creates nothing when another team has the name.

## How to get to it (user POV)

- Sign up, which leads to the form.
- Open `/` without a team.
- Go to `/create-team`.

## Driving it with Playwright

Preconditions:

- `pnpm verify:sanbi doctor` passes.
- The journey removes the signed-in user from `E2E Stoneway` first, so that they have no team.

Run `pnpm verify:sanbi check create-team`. It performs these steps.

- **Open the form.** Go to `/`. The URL becomes `/create-team` and `Team name *` appears.
- **Fill it in wrongly.** Fill `Team name *` with one letter and leave `Team URL *`. `Team name must be at least 2 characters` appears and `Create team` stays disabled.
- **Create the team.** Fill both fields and choose `Create team`. The button is disabled while the request runs, so it cannot be sent twice. `Upcoming sets` appears at the new team's address. The database has one member, who is the owner.
- **Act as the owner.** Create a song, then choose `Open actions menu` and `Archive`. `Song has been archived` appears and the database agrees.
- **Use a taken name.** Fill in `E2E Stoneway` with a new URL and choose `Create team`. The form stays open and no team is created.
- **Proof.** Each step saves a screenshot and an ARIA snapshot at both sizes.

## Gotchas

- The form does not say why a taken name was refused. `create-team-taken` proves only that nothing was created.
- Not mapped, so no report covers it: signing up itself, a taken URL, and an address with characters that are not allowed.
