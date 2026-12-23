import {
  createOrganizationMembershipWithOrganizationFixture,
  createUserFixture,
} from "@testUtils/fixtures";
import { createUuid } from "@testUtils/generators/createUuid";
import { and, eq } from "drizzle-orm";

import { appRouter } from "@server/api/root";
import { organizations, sets, songs } from "@server/db/schema";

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

type Role = "admin" | "member" | "owner";

const createMembership = (permissionType: Role) =>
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

  const createDb = (permissionType: Role, changedRows: { id: string }[]) => {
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

  it.each(actions)("%s is allowed for an owner", async (_name, _table, act) => {
    const { db, where } = createDb("owner", [{ id }]);

    await act(createCaller(db));

    expect(where).toHaveBeenCalledTimes(1);
  });

  it.each(actions)("%s is refused to a member", async (_name, _table, act) => {
    const { db, where } = createDb("member", [{ id }]);

    await expect(act(createCaller(db))).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    expect(where).not.toHaveBeenCalled();
  });
});

describe("creating an organization", () => {
  const input = { name: "New Team", slug: "new-team" };
  const createdOrganization = { id: organizationId, ...input };

  const createDb = ({
    creator = user,
    createdOrganizations = [createdOrganization],
  }: {
    creator?: typeof user | null;
    createdOrganizations?: (typeof createdOrganization)[];
  } = {}) => {
    const insertedMemberships = jest.fn().mockResolvedValue(undefined);
    const insertOutsideTransaction = jest.fn();
    const transactionDb = {
      insert: (table: unknown) =>
        table === organizations
          ? {
              values: () => ({
                onConflictDoNothing: () => ({
                  returning: jest.fn().mockResolvedValue(createdOrganizations),
                }),
              }),
            }
          : { values: insertedMemberships },
    };
    return {
      insertedMemberships,
      insertOutsideTransaction,
      db: {
        query: {
          users: { findFirst: jest.fn().mockResolvedValue(creator) },
          organizations: { findFirst: jest.fn().mockResolvedValue(undefined) },
        },
        insert: insertOutsideTransaction,
        transaction: (callback: (transaction: unknown) => unknown) =>
          callback(transactionDb),
      },
    };
  };

  it("makes the creator its owner in the same transaction", async () => {
    const { db, insertedMemberships, insertOutsideTransaction } = createDb();

    await expect(createCaller(db).organization.create(input)).resolves.toEqual([
      createdOrganization,
    ]);

    expect(insertedMemberships).toHaveBeenCalledWith({
      organizationId,
      userId,
      permissionType: "owner",
    });
    expect(insertOutsideTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["the user has no Sanbi account", { creator: null }, "BAD_REQUEST"],
    ["someone takes the name first", { createdOrganizations: [] }, "CONFLICT"],
  ])("adds no owner when %s", async (_name, options, code) => {
    const { db, insertedMemberships } = createDb(options);

    await expect(
      createCaller(db).organization.create(input),
    ).rejects.toMatchObject({ code });

    expect(insertedMemberships).not.toHaveBeenCalled();
  });
});
