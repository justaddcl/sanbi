import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createSetSectionSongWithSongDataFixture } from "@testUtils/fixtures/setSectionSongs";
import { createSongName } from "@testUtils/fixtures/songs/generators";
import { createUuid } from "@testUtils/generators/createUuid";
import { type TrpcMockModule } from "@testUtils/mocks/trpc";
import { createOrganizationMembershipFixture } from "@testUtils/models/user/fixtures";

import { formatSongKey } from "@lib/string/formatSongKey";

import { SongItem } from "../SongItem";

const mockUpdateDetails = jest.fn();
const mockMembership = createOrganizationMembershipFixture();

jest.mock("@modules/users/api/queries", () => ({
  useUserQuery: () => ({
    data: { memberships: [mockMembership] },
    isAuthLoaded: true,
    isLoading: false,
  }),
}));

jest.mock("@lib/trpc", () => {
  const { mockTrpc } = jest.requireActual<TrpcMockModule>(
    "@testUtils/mocks/trpc",
  );
  const useMutation = () => ({ mutate: jest.fn(), isPending: false });

  return {
    trpc: {
      ...mockTrpc,
      setSectionSong: {
        ...mockTrpc.setSectionSong,
        updateDetails: {
          useMutation: () => ({
            mutate: mockUpdateDetails,
            isPending: false,
          }),
        },
        delete: { useMutation },
        swapSongWithPrevious: { useMutation },
        swapSongWithNext: { useMutation },
        moveSongToPreviousSection: { useMutation },
        moveSongToNextSection: { useMutation },
      },
    },
  };
});

jest.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("usehooks-ts", () => ({
  useMediaQuery: () => true,
  useDebounceValue: <Value,>(value: Value) => [value],
}));

const setSectionSong = createSetSectionSongWithSongDataFixture({
  key: "c",
  notes: createSongName(),
});

const renderSongItem = (withActionsMenu: boolean) => {
  const props = {
    setSectionSong,
    setId: createUuid(),
    setSectionType: createSongName(),
    index: 1,
  };

  return render(
    withActionsMenu ? (
      <SongItem
        {...props}
        withActionsMenu
        isFirstSong
        isLastSong
        isInFirstSection
        isInLastSection
      />
    ) : (
      <SongItem {...props} />
    ),
  );
};

describe("SongItem", () => {
  beforeAll(() => {
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
  });

  it.each([true, false])(
    "renders no form around a displayed song (actions menu: %s)",
    (withActionsMenu) => {
      const { container } = renderSongItem(withActionsMenu);

      expect(screen.getByText(setSectionSong.song.name)).toBeInTheDocument();
      expect(container.querySelector("form")).not.toBeInTheDocument();
    },
  );

  it("submits the changed key and notes", async () => {
    const newNotes = createSongName();
    const { container } = renderSongItem(true);

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Open actions menu" }),
      { key: "Enter" },
    );
    const editItem = await screen.findByRole("menuitem", {
      name: "Edit song action",
    });
    // The edit fields are validated as they appear.
    await act(async () => {
      fireEvent.click(editItem);
    });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    const option = await screen.findByRole("option", {
      name: formatSongKey("d"),
    });
    await act(async () => {
      fireEvent.keyDown(option, { key: "Enter" });
    });
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: newNotes },
      });
    });
    // The form validates as it changes, and only then allows saving.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    });
    // Saving validates the form before it sends anything.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });

    await waitFor(() => {
      expect(mockUpdateDetails).toHaveBeenCalledWith(
        {
          id: setSectionSong.id,
          organizationId: mockMembership.organizationId,
          key: "d",
          notes: newNotes,
        },
        expect.anything(),
      );
    });
    await waitFor(() => {
      expect(container.querySelector("form")).not.toBeInTheDocument();
    });
  });
});
