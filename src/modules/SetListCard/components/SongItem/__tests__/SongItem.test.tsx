import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createSetWithSectionsSongsAndEventTypeFixture } from "@testUtils/fixtures/sets";
import { createSetSectionWithSongsFixture } from "@testUtils/fixtures/setSections";
import { createSetSectionSongWithSongDataFixture } from "@testUtils/fixtures/setSectionSongs";
import { createSongName } from "@testUtils/fixtures/songs/generators";
import { createUuid } from "@testUtils/generators/createUuid";
import { createOrganizationMembershipFixture } from "@testUtils/models/user/fixtures";
import { type TRPCLink } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import { toast } from "sonner";

import { songKeys } from "@lib/constants";
import { formatSongKey } from "@lib/string/formatSongKey";
import { trpc } from "@lib/trpc";
import { type SetSectionSongWithSongData } from "@lib/types";
import { type AppRouter } from "@server/api/root";

import { SongItem } from "../SongItem";

const mockMembership = createOrganizationMembershipFixture();

jest.mock("@modules/users/api/queries", () => ({
  useUserQuery: () => ({
    data: { memberships: [mockMembership] },
    isAuthLoaded: true,
    isLoading: false,
  }),
}));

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
const setSectionType = createSongName();
/** A time after the song on screen was last stored. */
const later = (seconds: number) =>
  new Date(setSectionSong.updatedAt.getTime() + seconds * 1000);
const setInput = {
  setId: createUuid(),
  organizationId: mockMembership.organizationId,
};

const createStoredSet = (changes: Partial<SetSectionSongWithSongData> = {}) =>
  createSetWithSectionsSongsAndEventTypeFixture({
    id: setInput.setId,
    organizationId: setInput.organizationId,
    sections: [
      createSetSectionWithSongsFixture({
        songs: [{ ...setSectionSong, ...changes }],
      }),
    ],
  });

/** A request the app has sent, which the test answers when it chooses. */
type HeldRequest = {
  path: string;
  input: unknown;
  respond: (data?: unknown) => void;
  reject: () => void;
};

let requests: HeldRequest[] = [];
let queryClient: QueryClient;

/** Stands in for the network. Everything above it is the real client. */
const holdRequests: TRPCLink<AppRouter> =
  () =>
  ({ op }) =>
    observable((observer) => {
      requests.push({
        path: op.path,
        input: op.input,
        respond: (data) => {
          observer.next({ result: { data } });
          observer.complete();
        },
        reject: () => observer.error(new Error() as never),
      });
    });

const findRequest = async (path: string) => {
  await waitFor(() => {
    expect(requests.map((request) => request.path)).toContain(path);
  });
  return requests.findLast((request) => request.path === path)!;
};

const findSave = () => findRequest("setSectionSong.updateDetails");

type SongProps = {
  withActionsMenu?: boolean;
  /** A new value remounts the song, as moving it to another section does. */
  place?: number;
  /** Off while the song is not on screen. */
  isShown?: boolean;
};

/** Shows the song as the set query holds it. */
const StoredSongItem = ({
  withActionsMenu = true,
  place = 0,
  isShown = true,
}: SongProps) => {
  const { data: set } = trpc.set.get.useQuery(setInput, { enabled: isShown });
  const storedSong = set?.sections[0]?.songs[0];

  if (!isShown || !storedSong) {
    return null;
  }

  const props = {
    setSectionSong: storedSong,
    setId: setInput.setId,
    setSectionType,
    index: 1,
  };

  return withActionsMenu ? (
    <SongItem
      key={place}
      {...props}
      withActionsMenu
      isFirstSong
      isLastSong
      isInFirstSection
      isInLastSection
    />
  ) : (
    <SongItem key={place} {...props} />
  );
};

const renderSongItem = (initialProps: SongProps = {}) => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(
    getQueryKey(trpc.set.get, setInput, "query"),
    createStoredSet(),
  );
  const client = trpc.createClient({ links: [holdRequests] });
  const app = (props: SongProps) => (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <StoredSongItem {...props} />
      </QueryClientProvider>
    </trpc.Provider>
  );
  const view = render(app(initialProps));

  return {
    container: view.container,
    show: (props: SongProps) => view.rerender(app(props)),
  };
};

/** Changes the stored song from outside the editor, as a refetch would. */
const changeStoredSong = (changes: Partial<SetSectionSongWithSongData>) =>
  act(async () => {
    queryClient.setQueryData(
      getQueryKey(trpc.set.get, setInput, "query"),
      createStoredSet(changes),
    );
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

const finishSave = async (failed = false) => {
  const request = await findSave();
  await act(async () => {
    if (failed) {
      request.reject();
    } else {
      // The server answers with the row as it stored it.
      request.respond({
        ...setSectionSong,
        ...(request.input as Partial<SetSectionSongWithSongData>),
        updatedAt: later(1),
      });
    }
  });
};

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

  beforeEach(() => {
    requests = [];
  });

  it.each([true, false])(
    "renders no form around a displayed song (actions menu: %s)",
    (withActionsMenu) => {
      const { container } = renderSongItem({ withActionsMenu });

      expect(screen.getByText(setSectionSong.song.name)).toBeInTheDocument();
      expect(container.querySelector("form")).not.toBeInTheDocument();
    },
  );

  it("submits the changed key and notes", async () => {
    const newNotes = createSongName();
    const { container } = renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await typeNotes(newNotes);
    await save();

    expect((await findSave()).input).toEqual({
      id: setSectionSong.id,
      organizationId: mockMembership.organizationId,
      key: newKey,
      notes: newNotes,
    });
    expect(container.querySelector("form")).not.toBeInTheDocument();
  });

  it("reopens with what was saved, before the set is refetched", async () => {
    const newNotes = createSongName();
    renderSongItem();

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

    await waitFor(async () => {
      expect((await findSave()).input).toEqual(
        expect.objectContaining({ key: newKey, notes: newNotes }),
      );
    });
  });

  it("cannot be edited during a save, even after it is remounted", async () => {
    const { show } = renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await save();
    await findSave();
    show({ place: 1 });

    expect(await openActionsMenu()).toHaveAttribute("aria-disabled", "true");

    await finishSave();

    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", { name: "Edit song action" }),
      ).not.toHaveAttribute("aria-disabled");
    });
  });

  it("keeps what was saved when an older fetch answers late", async () => {
    const { show } = renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await save();
    await findSave();
    act(() => {
      void queryClient.invalidateQueries();
    });
    const olderFetch = await findRequest("set.get");
    // Leaving the page, so that nothing is there to fetch the set again.
    show({ isShown: false });
    await finishSave();
    await act(async () => {
      olderFetch.respond(createStoredSet());
    });
    show({});

    await openEditor();
    expectUnchangedEditor({ ...setSectionSong, key: newKey });
  });

  it("leaves a newer change alone when the save answers late", async () => {
    const newerChange = { notes: createSongName(), updatedAt: later(2) };
    renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await save();
    await findSave();
    await changeStoredSong(newerChange);
    await finishSave();

    await openEditor();
    expectUnchangedEditor({ ...setSectionSong, ...newerChange });
  });

  it("reports a rejected save after the song is remounted", async () => {
    const reportError = jest.spyOn(toast, "error");
    const { show } = renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await save();
    await findSave();
    show({ place: 1 });
    await finishSave(true);

    await waitFor(() => {
      expect(reportError).toHaveBeenCalled();
    });
  });

  it("reopens with the stored values after a rejected save", async () => {
    renderSongItem();

    await openEditor();
    await chooseKey(newKey);
    await typeNotes(createSongName());
    await save();
    await finishSave(true);

    await openEditor();
    expectUnchangedEditor(setSectionSong);
  });

  it("opens with values that changed since it was last shown", async () => {
    const changes = { key: newKey, notes: createSongName() };
    renderSongItem();

    await changeStoredSong(changes);
    await openEditor();

    expectUnchangedEditor(changes);
  });

  it("keeps a draft when the stored song changes", async () => {
    const draftNotes = createSongName();
    renderSongItem();

    await openEditor();
    await typeNotes(draftNotes);
    await changeStoredSong({ notes: createSongName() });

    expect(screen.getByRole("textbox")).toHaveValue(draftNotes);
  });
});
