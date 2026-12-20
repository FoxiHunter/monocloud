import { PGlite } from "@electric-sql/pglite";

import type { Db, Row } from "../../src/server/db";
import { applySchema, createPgliteDb } from "../../src/server/localDb";

export type TestDb = {
  db: Db;
  pglite: PGlite;
  reset(): Promise<void>;
  createUser(email: string): Promise<string>;
  close(): Promise<void>;
};

export async function createTestDb(): Promise<TestDb> {
  const pglite = await PGlite.create();
  await applySchema(pglite);

  return {
    db: createPgliteDb(pglite),
    pglite,
    async reset() {
      await pglite.exec("TRUNCATE operations, users RESTART IDENTITY CASCADE");
    },
    async createUser(email: string) {
      const { rows } = await pglite.query<{ id: string }>(
        `INSERT INTO users (email, handle, display_name, password_hash)
         VALUES ($1, $1, $1, 'test-hash')
         RETURNING id`,
        [email],
      );
      const user = rows[0];
      if (user === undefined) {
        throw new Error("Тестовый пользователь не создан");
      }
      return user.id;
    },
    close: () => pglite.close(),
  };
}

export function failOnBalanceUpdate(db: Db): Db {
  return {
    query: db.query,
    transaction: (fn) =>
      db.transaction((tx) =>
        fn({
          query<T extends Row>(text: string, params?: unknown[]) {
            if (text.trimStart().startsWith("UPDATE users")) {
              return Promise.reject(new Error("Соединение с базой оборвалось"));
            }
            return tx.query<T>(text, params);
          },
        }),
      ),
  };
}
