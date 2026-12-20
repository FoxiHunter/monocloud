import pg from "pg";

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

let defaultDb: Db | undefined;

export function getDb(): Db {
  if (defaultDb === undefined) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("Не задана переменная окружения DATABASE_URL");
    }
    defaultDb = createPgDb(createPool(connectionString));
  }
  return defaultDb;
}
