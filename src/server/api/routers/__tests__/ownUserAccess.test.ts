import {
  createOrganizationMembershipWithOrganizationFixture,
  createUserFixture,
} from "@testUtils/fixtures";
import { createUserId } from "@testUtils/fixtures/users";
import { eq } from "drizzle-orm";

import { appRouter } from "@server/api/root";
import { organizationMemberships, users } from "@server/db/schema";

jest.mock("@clerk/nextjs/server", () => ({ auth: jest.fn() }));
jest.mock("superjson", () => ({ __esModule: true, default: {} }));
jest.mock("@/server/db", () => ({ db: {} }));

const user = createUserFixture();
const otherUser = createUserFixture();
const membership = createOrganizationMembershipWithOrganizationFixture({
  userId: user.id,
});

const createDb = () => ({
  query: {
    users: { findFirst: jest.fn().mockResolvedValue(user) },
    organizationMemberships: {
      findFirst: jest.fn().mockResolvedValue(membership),
    },
  },
});

type Db = ReturnType<typeof createDb>;

const createCaller = (db: Db) =>
  appRouter.createCaller({
    auth: { userId: user.id },
    db,
    headers: new Headers(),
  } as never);

type Caller = ReturnType<typeof createCaller>;

const queries = [
  {
    name: "user.getUser",
    read: (api: Caller, userId: string) => api.user.getUser({ userId }),
    findFirst: (db: Db) => db.query.users.findFirst,
    ownFilter: eq(users.id, user.id),
    ownRecord: user,
  },
  {
    name: "organizationMemberships.forUser",
    read: (api: Caller, userId: string) =>
      api.organizationMemberships.forUser({ userId }),
    findFirst: (db: Db) => db.query.organizationMemberships.findFirst,
    ownFilter: eq(organizationMemberships.userId, user.id),
    ownRecord: membership,
  },
];

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(queries)("$name", ({ read, findFirst, ownFilter, ownRecord }) => {
  it("returns the signed-in user's own record", async () => {
    const db = createDb();

    await expect(read(createCaller(db), user.id)).resolves.toEqual(ownRecord);

    expect(findFirst(db)).toHaveBeenCalledWith(
      expect.objectContaining({ where: ownFilter }),
    );
  });

  it.each([
    ["another user's ID", otherUser.id],
    ["an ID that belongs to nobody", createUserId()],
  ])("refuses %s without a database query", async (_case, userId) => {
    const db = createDb();

    await expect(read(createCaller(db), userId)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "FORBIDDEN",
    });

    expect(findFirst(db)).not.toHaveBeenCalled();
  });
});
