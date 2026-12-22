import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createSongFixture } from "@testUtils/fixtures/songs";
import { createUserFixture } from "@testUtils/fixtures/users";
import { toast } from "sonner";

import { CreateSongForm } from "../CreateSongForm";

const mockSong = createSongFixture();
const mockUser = createUserFixture();
const mockCreateSong = jest.fn();
const mockPush = jest.fn();

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ userId: mockUser.id }),
}));
jest.mock("@lib/trpc", () => ({
  trpc: {
    song: { create: { useMutation: () => ({ mutateAsync: mockCreateSong }) } },
    user: {
      getUser: {
        useQuery: () => ({
          data: {
            ...mockUser,
            memberships: [{ organizationId: mockSong.organizationId }],
          },
        }),
      },
    },
  },
}));
jest.mock("sonner", () => ({
  toast: {
    error: jest.fn(),
    loading: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
  },
}));

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = jest.fn();
});

afterAll(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
});

it("warns when creation returns no song and stays on the form", async () => {
  mockCreateSong.mockResolvedValueOnce([]);
  const onSubmit = jest.fn();
  render(<CreateSongForm onSubmit={onSubmit} />);

  fireEvent.change(screen.getByRole("textbox", { name: /Song name/ }), {
    target: { value: mockSong.name },
  });
  fireEvent.keyDown(screen.getByRole("combobox", { name: /Preferred key/ }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("option", { name: "C" }));
  const createSong = screen.getByRole("button", { name: "Create song" });
  await waitFor(() => expect(createSong).toBeEnabled());
  fireEvent.click(createSong);

  await waitFor(() => expect(toast.warning).toHaveBeenCalled());
  expect(toast.success).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});
