import {
  createOrganizationMembershipWithOrganizationFixture,
  createUserFixture,
} from "@testUtils/fixtures";
import { createUuid } from "@testUtils/generators/createUuid";
import { and, eq } from "drizzle-orm";

import { appRouter } from "@server/api/root";
import { sets, songs } from "@server/db/schema";

jest.mock("@clerk/nextjs/server", () => ({ auth: jest.fn() }));
jest.mock("superjson", () => ({ __esModule: true, default: {} }));
jest.mock("@/server/db", () => ({
  db: {
    query: {
      users: { findFirst: jest.fn() },
      organizations: { findFirst: jest.fn() },
    },
  },
}));

const userId = "user_123";
const organizationId = createUuid();
const user = createUserFixture({ id: userId });

const mockedServerDb: {
  db: {
    query: {
      users: { findFirst: jest.Mock };
      organizations: { findFirst: jest.Mock };
    };
  };
} = jest.requireMock("@/server/db");

const createCaller = (db: unknown) =>
  appRouter.createCaller({
    auth: { userId },
    db,
    headers: new Headers(),
  } as never);

const createMembership = (permissionType: "admin" | "member") =>
  createOrganizationMembershipWithOrganizationFixture({
    organizationId,
    permissionType,
    userId,
  });

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  mockedServerDb.db.query.users.findFirst.mockResolvedValue(user);
  mockedServerDb.db.query.organizations.findFirst.mockResolvedValue({
    id: organizationId,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("admin actions on sets and songs", () => {
  const id = createUuid();
  type Caller = ReturnType<typeof createCaller>;
  const setInput = { organizationId, setId: id };
  const songInput = { organizationId, songId: id };
  const actions = [
    ["set.archive", sets, (api: Caller) => api.set.archive(setInput)],
    ["set.unarchive", sets, (api: Caller) => api.set.unarchive(setInput)],
    ["set.delete", sets, (api: Caller) => api.set.delete(setInput)],
    ["song.archive", songs, (api: Caller) => api.song.archive(songInput)],
    ["song.unarchive", songs, (api: Caller) => api.song.unarchive(songInput)],
    ["song.delete", songs, (api: Caller) => api.song.delete(songInput)],
  ] as const;

  const createDb = (
    permissionType: "admin" | "member",
    changedRows: { id: string }[],
  ) => {
    const where = jest.fn(() => ({
      returning: jest.fn().mockResolvedValue(changedRows),
    }));
    return {
      where,
      db: {
        query: {
          organizationMemberships: {
            findFirst: jest
              .fn()
              .mockResolvedValue(createMembership(permissionType)),
          },
        },
        update: jest.fn(() => ({ set: jest.fn(() => ({ where })) })),
        delete: jest.fn(() => ({ where })),
      },
    };
  };

  it.each(actions)(
    "%s changes only a record of the admin's organization",
    async (_name, table, act) => {
      const { db, where } = createDb("admin", [{ id }]);

      await act(createCaller(db));

      expect(where).toHaveBeenCalledWith(
        and(eq(table.id, id), eq(table.organizationId, organizationId)),
      );
    },
  );

  it.each(actions)(
    "%s returns NOT_FOUND when nothing in the organization matches",
    async (_name, _table, act) => {
      const { db } = createDb("admin", []);

      await expect(act(createCaller(db))).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    },
  );

  it.each(actions)("%s is refused to a member", async (_name, _table, act) => {
    const { db, where } = createDb("member", [{ id }]);

    await expect(act(createCaller(db))).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    expect(where).not.toHaveBeenCalled();
  });
});

describe("joining an organization", () => {
  const createDb = (existingMember?: { userId: string }) => {
    const insert = jest.fn(() => ({
      values: jest.fn((values: unknown) => ({
        onConflictDoNothing: () => ({
          returning: jest.fn().mockResolvedValue([values]),
        }),
      })),
    }));
    const lock = jest.fn().mockResolvedValue([]);
    const transactionDb = {
      select: () => ({ from: () => ({ where: () => ({ for: lock }) }) }),
      query: {
        organizationMemberships: {
          findFirst: jest.fn().mockResolvedValue(existingMember),
        },
      },
      insert,
    };
    return {
      insert,
      lock,
      db: {
        query: {
          users: { findFirst: jest.fn().mockResolvedValue(user) },
          organizations: {
            findFirst: jest.fn().mockResolvedValue({ id: organizationId }),
          },
          organizationMemberships: {
            findFirst: jest.fn().mockResolvedValue(undefined),
          },
        },
        transaction: (callback: (transaction: unknown) => unknown) =>
          callback(transactionDb),
      },
    };
  };
  const input = {
    organizationId,
    userId,
    permissionType: "owner" as const,
  };

  it("lets the creator become the first member", async () => {
    const { db, lock } = createDb();

    await expect(
      createCaller(db).organizationMemberships.create(input),
    ).resolves.toEqual([input]);

    expect(lock).toHaveBeenCalledWith("update");
  });

  it.each([
    ["an organization with members", input, { userId: "user_other" }],
    [
      "on behalf of someone else",
      { ...input, userId: "user_other" },
      undefined,
    ],
  ])("refuses joining %s", async (_name, membership, existingMember) => {
    const { db, insert } = createDb(existingMember);

    await expect(
      createCaller(db).organizationMemberships.create(membership),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(insert).not.toHaveBeenCalled();
  });
});

describe("deleting an organization", () => {
  const createDb = (existingMember?: { userId: string }) => {
    const deleteOrganization = jest.fn(() => ({
      where: () => ({
        returning: jest.fn().mockResolvedValue([{ id: organizationId }]),
      }),
    }));
    return {
      deleteOrganization,
      db: {
        query: {
          organizationMemberships: {
            findFirst: jest.fn().mockResolvedValue(existingMember),
          },
        },
        delete: deleteOrganization,
      },
    };
  };

  it("undoes a team that has no members", async () => {
    const { db, deleteOrganization } = createDb();

    await createCaller(db).organization.delete({ organizationId });

    expect(deleteOrganization).toHaveBeenCalledTimes(1);
  });

  it("refuses when the organization has members", async () => {
    const { db, deleteOrganization } = createDb({ userId });

    await expect(
      createCaller(db).organization.delete({ organizationId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(deleteOrganization).not.toHaveBeenCalled();
  });
});
