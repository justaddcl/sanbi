import type * as ReactTypes from "react";
import { useEffect, useState } from "react";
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

import { songKeys } from "@lib/constants";
import { formatSongKey } from "@lib/string/formatSongKey";
import { type SetSectionSongWithSongData } from "@lib/types";

import { SongItem } from "../SongItem";

type StoredSet = { sections: { songs: SetSectionSongWithSongData[] }[] };

type ReactModule = typeof ReactTypes;

type SaveCallbacks = {
  onSuccess?: (data: unknown, variables: unknown) => void;
  onError?: (error: Error, variables: unknown) => void;
  onSettled?: (data: unknown, error: unknown, variables: unknown) => void;
};

const mockUpdateDetails = jest.fn();
/** Changes what the set query holds for the song on screen. */
let mockSetData: (
  input: unknown,
  update: (set: StoredSet) => StoredSet,
) => void;
/** Ends the save in flight, as the server would. */
let mockFinishSave: (error?: Error) => void;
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
  const { useState } = jest.requireActual<ReactModule>("react");
  const useMutation = () => ({ mutate: jest.fn(), isPending: false });
  const useUpdateDetails = (options: SaveCallbacks = {}) => {
    const [isPending, setIsPending] = useState(false);

    return {
      isPending,
      mutate: (variables: unknown, callbacks: SaveCallbacks) => {
        mockUpdateDetails(variables, callbacks);
        setIsPending(true);
        mockFinishSave = (error) => {
          setIsPending(false);
          for (const { onSuccess, onError, onSettled } of [
            options,
            callbacks,
          ]) {
            if (error) {
              onError?.(error, variables);
            } else {
              onSuccess?.(undefined, variables);
            }
            onSettled?.(undefined, error, variables);
          }
        };
      },
    };
  };

  return {
    trpc: {
      ...mockTrpc,
      useUtils: () => ({
        ...mockTrpc.useUtils(),
        set: {
          get: {
            // Never refetches, so only what was written to the cache shows.
            invalidate: jest.fn(),
            setData: (input: unknown, update: (set: StoredSet) => StoredSet) =>
              mockSetData(input, update),
          },
        },
      }),
      setSectionSong: {
        ...mockTrpc.setSectionSong,
        updateDetails: { useMutation: useUpdateDetails },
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
const newKey = songKeys.find((key) => key !== setSectionSong.key)!;
const setId = createUuid();
const setSectionType = createSongName();

/** Shows the song as the set query holds it, so that cache writes show. */
const StoredSongItem = ({ withActionsMenu }: { withActionsMenu: boolean }) => {
  const [set, setSet] = useState<StoredSet>({
    sections: [{ songs: [setSectionSong] }],
  });
  useEffect(() => {
    mockSetData = (_, update) => setSet(update);
  }, []);

  const props = {
    setSectionSong: set.sections[0]!.songs[0]!,
    setId,
    setSectionType,
    index: 1,
  };

  return withActionsMenu ? (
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
  );
};

const renderSongItem = (withActionsMenu: boolean) =>
  render(<StoredSongItem withActionsMenu={withActionsMenu} />);

/** Changes the stored song from outside the editor, as a refetch would. */
const changeStoredSong = (changes: Partial<SetSectionSongWithSongData>) =>
  act(async () => {
    mockSetData(undefined, (set) => ({
      sections: [{ songs: [{ ...set.sections[0]!.songs[0]!, ...changes }] }],
    }));
  });

const openActionsMenu = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Open actions menu" }), {
    key: "Enter",
  });
  return screen.findByRole("menuitem", { name: "Edit song action" });
};

const openEditor = async () => {
  const editItem = await openActionsMenu();
  // The edit fields are validated as they appear.
  await act(async () => {
    fireEvent.click(editItem);
  });
};

const chooseKey = async (
  key: NonNullable<SetSectionSongWithSongData["key"]>,
) => {
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const option = await screen.findByRole("option", {
    name: formatSongKey(key),
  });
  await act(async () => {
    fireEvent.keyDown(option, { key: "Enter" });
  });
};

const typeNotes = (notes: string) =>
  act(async () => {
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: notes },
    });
  });

const save = async () => {
  // The form validates as it changes, and only then allows saving.
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
  // Saving validates the form before it sends anything.
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
};

const finishSave = (error?: Error) =>
  act(async () => {
    mockFinishSave(error);
  });

const cancel = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

const expectUnchangedEditor = ({
  key,
  notes,
}: Pick<SetSectionSongWithSongData, "key" | "notes">) => {
  expect(screen.getByRole("combobox")).toHaveTextContent(formatSongKey(key!));
  expect(screen.getByRole("textbox")).toHaveValue(notes);
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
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

    await openEditor();
    await chooseKey(newKey);
    await typeNotes(newNotes);
    await save();

    await waitFor(() => {
      expect(mockUpdateDetails).toHaveBeenCalledWith(
        {
          id: setSectionSong.id,
          organizationId: mockMembership.organizationId,
          key: newKey,
          notes: newNotes,
        },
        expect.anything(),
      );
    });
    await waitFor(() => {
      expect(container.querySelector("form")).not.toBeInTheDocument();
    });
  });

  it("reopens with what was saved, before the set is refetched", async () => {
    const newNotes = createSongName();
    renderSongItem(true);

    await openEditor();
    await chooseKey(newKey);
    await save();
    await finishSave();

    await openEditor();
    expectUnchangedEditor({ ...setSectionSong, key: newKey });
    await cancel();

    await openEditor();
    await typeNotes(newNotes);
    await save();

    expect(mockUpdateDetails).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: newKey, notes: newNotes }),
      expect.anything(),
    );
  });

  it("cannot be edited again until the save finishes", async () => {
    renderSongItem(true);

    await openEditor();
    await chooseKey(newKey);
    await save();

    expect(await openActionsMenu()).toHaveAttribute("aria-disabled", "true");
  });

  it("reopens with the stored values after a rejected save", async () => {
    renderSongItem(true);

    await openEditor();
    await chooseKey(newKey);
    await typeNotes(createSongName());
    await save();
    await finishSave(new Error());

    await openEditor();
    expectUnchangedEditor(setSectionSong);
  });

  it("opens with values that changed since it was last shown", async () => {
    const changes = { key: newKey, notes: createSongName() };
    renderSongItem(true);

    await changeStoredSong(changes);
    await openEditor();

    expectUnchangedEditor(changes);
  });

  it("keeps a draft when the stored song changes", async () => {
    const draftNotes = createSongName();
    renderSongItem(true);

    await openEditor();
    await typeNotes(draftNotes);
    await changeStoredSong({ notes: createSongName() });

    expect(screen.getByRole("textbox")).toHaveValue(draftNotes);
  });
});
