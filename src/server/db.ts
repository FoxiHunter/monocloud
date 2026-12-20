import path from "node:path";

import pg from "pg";

import { createLocalDb } from "./localDb";

export type Row = Record<string, unknown>;

export type Queryable = {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type Db = Queryable & {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
};

export function createPgDb(pool: pg.Pool): Db {
  return {
    async query<T extends Row>(text: string, params?: unknown[]) {
      const result = await pool.query<T>(text, params);
      return { rows: result.rows };
    },

    async transaction<T>(fn: (tx: Queryable) => Promise<T>) {
      const client = await pool.connect();
      const tx: Queryable = {
        async query<R extends Row>(text: string, params?: unknown[]) {
          const result = await client.query<R>(text, params);
          return { rows: result.rows };
        },
      };
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          broken = true;
        }
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString });
  pool.on("error", (error) => {
    console.error("Оборвалось простаивающее соединение с PostgreSQL", error);
  });
  return pool;
}

export const LOCAL_DATA_DIR = path.join(process.cwd(), ".data", "pglite");

export function createDefaultDb(env: Record<string, string | undefined> = process.env): Db {
  const connectionString = env.DATABASE_URL;
  if (connectionString) {
    return createPgDb(createPool(connectionString));
  }
  if (env.VERCEL) {
    throw new Error("Не задана переменная окружения DATABASE_URL");
  }
  return createLocalDb(LOCAL_DATA_DIR);
}

const globalStore = globalThis as typeof globalThis & { monocloudDb?: Db };

export function getDb(): Db {
  globalStore.monocloudDb ??= createDefaultDb();
  return globalStore.monocloudDb;
}
