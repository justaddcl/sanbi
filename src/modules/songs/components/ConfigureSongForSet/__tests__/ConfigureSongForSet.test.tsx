import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createSetSectionWithSongsFixture } from "@testUtils/fixtures/setSections";
import {
  mockInvalidateSet,
  resetMockTrpc,
  type TrpcMockModule,
} from "@testUtils/mocks/trpc";
import { createSearchSongResultFixture } from "@testUtils/models/search/fixtures";
import { toast } from "sonner";

import { CommandDialog } from "@components/ui/command";

import { ConfigureSongForSet } from "../ConfigureSongForSet";

const mockSection = createSetSectionWithSongsFixture();
const mockCreateSongInSection = jest.fn();

jest.mock("@modules/users/api/queries", () => ({
  useUserQuery: () => ({
    data: { memberships: [{ organizationId: mockSection.organizationId }] },
    isAuthLoaded: true,
    isLoading: false,
  }),
}));

jest.mock("@lib/trpc", () => {
  const { mockTrpc } = jest.requireActual<TrpcMockModule>(
    "@testUtils/mocks/trpc",
  );

  return {
    trpc: {
      ...mockTrpc,
      song: {
        ...mockTrpc.song,
        getLastPlayInstance: { useQuery: () => ({ isLoading: false }) },
      },
      setSection: {
        ...mockTrpc.setSection,
        getSectionsForSet: { useQuery: () => ({ data: [mockSection] }) },
      },
      setSectionSong: {
        create: {
          useMutation: () => ({ mutateAsync: mockCreateSongInSection }),
        },
      },
    },
  };
});

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));

jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => ({ isDesktop: true, textSize: "body-small" }),
}));

describe("ConfigureSongForSet", () => {
  beforeEach(() => {
    resetMockTrpc();
    window.ResizeObserver = class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    };
  });

  afterEach(() => {
    delete (window as Partial<Window & typeof globalThis>).ResizeObserver;
  });

  it("keeps the configured song open and allows a retry after a failed add", async () => {
    const error = new Error("Could not save the set song");
    mockCreateSongInSection
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce([]);
    const selectedSong = createSearchSongResultFixture();
    const onSubmit = jest.fn();
    const setDialogStep = jest.fn();
    render(
      <CommandDialog dialogTitle="Configure song" open>
        <ConfigureSongForSet
          existingSetSections={[mockSection]}
          selectedSong={selectedSong}
          setDialogStep={setDialogStep}
          onSubmit={onSubmit}
          setId={mockSection.setId}
          prePopulatedSetSectionId={mockSection.id}
        />
      </CommandDialog>,
    );

    const addSong = screen.getByRole("button", { name: "Add song" });
    await waitFor(() => expect(addSong).toBeEnabled());
    fireEvent.click(addSong);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining(error.message),
      ),
    );
    expect(mockInvalidateSet).not.toHaveBeenCalled();
    expect(setDialogStep).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    await waitFor(() => expect(addSong).toBeEnabled());
    fireEvent.click(addSong);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(setDialogStep).toHaveBeenCalledWith("search");
    expect(mockInvalidateSet).toHaveBeenCalledTimes(1);
  });
});
