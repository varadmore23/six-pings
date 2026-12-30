import { createHmac } from "node:crypto";

/**
 * Turns the id of a puzzle into the seed it is made from. Players see the ids and anyone may read this code, so
 * without a secret in between they could make the puzzle themselves and look up its answer.
 */
export const seedsFrom = (secret: string) => (id: string): string => createHmac("sha256", secret).update(id).digest("hex");
