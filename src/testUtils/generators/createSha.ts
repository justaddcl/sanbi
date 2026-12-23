import { faker } from "@faker-js/faker";

/** A commit or tree ID. */
export const createSha = () =>
  faker.string.hexadecimal({ length: 40, casing: "lower", prefix: "" });
