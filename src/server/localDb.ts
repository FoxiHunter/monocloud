import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";

import type { Db, Queryable, Row } from "./db";

type PgliteQuery = Pick<PGlite, "query">;

function asQueryable(target: PgliteQuery): Queryable {
  return {
    async query<T extends Row>(text: string, params?: unknown[]) {
      const result = await target.query<T>(text, params);
      return { rows: result.rows };
    },
  };
}

export function createPgliteDb(pglite: PGlite): Db {
  return {
    ...asQueryable(pglite),
    transaction: (fn) => pglite.transaction((tx) => fn(asQueryable(tx))),
  };
}

export async function applySchema(pglite: PGlite): Promise<void> {
  const schema = await readFile(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  await pglite.exec(schema);
}

export function createLocalDb(dataDir: string): Db {
  let ready: Promise<Db> | undefined;

  function open(): Promise<Db> {
    ready ??= (async () => {
      await mkdir(dataDir, { recursive: true });
      const pglite = await PGlite.create(dataDir);
      await applySchema(pglite);
      return createPgliteDb(pglite);
    })().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  }

  return {
    async query<T extends Row>(text: string, params?: unknown[]) {
      const db = await open();
      return db.query<T>(text, params);
    },
    async transaction(fn) {
      const db = await open();
      return db.transaction(fn);
    },
  };
}
