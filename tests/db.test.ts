import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import type pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultDb, createPgDb, createPool } from "../src/server/db";
import { applySchema, createLocalDb } from "../src/server/localDb";

function fakePool(failOn?: string) {
  const calls: string[] = [];
  const released: Array<boolean | Error | undefined> = [];
  const client = {
    async query(text: string) {
      calls.push(text);
      if (text === failOn) {
        throw new Error(`Сбой на ${text}`);
      }
      return { rows: [] };
    },
    release(error?: boolean | Error) {
      released.push(error);
    },
  };
  const pool = {
    connect: async () => client,
  };
  return { db: createPgDb(pool as unknown as pg.Pool), calls, released };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createPgDb.transaction", () => {
  it("успешная транзакция идёт BEGIN, запросы, COMMIT и возвращает клиента в пул", async () => {
    const { db, calls, released } = fakePool();

    const result = await db.transaction(async (tx) => {
      await tx.query("SELECT 1");
      return "готово";
    });

    expect(result).toBe("готово");
    expect(calls).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(released).toEqual([false]);
  });

  it("при ошибке внутри транзакции делает ROLLBACK и пробрасывает исходную ошибку", async () => {
    const { db, calls, released } = fakePool();
    const failure = new Error("Сбой в wallet");

    await expect(
      db.transaction(async (tx) => {
        await tx.query("SELECT 1");
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(calls).toEqual(["BEGIN", "SELECT 1", "ROLLBACK"]);
    expect(released).toEqual([false]);
  });

  it("если упал и ROLLBACK, пробрасывает исходную ошибку и закрывает клиента", async () => {
    const { db, released } = fakePool("ROLLBACK");
    const failure = new Error("Сбой в wallet");

    await expect(
      db.transaction(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(released).toEqual([true]);
  });

  it("если упал COMMIT, откатывает транзакцию и пробрасывает ошибку COMMIT", async () => {
    const { db, calls, released } = fakePool("COMMIT");

    await expect(db.transaction(async () => "готово")).rejects.toThrow("Сбой на COMMIT");

    expect(calls).toEqual(["BEGIN", "COMMIT", "ROLLBACK"]);
    expect(released).toEqual([false]);
  });
});

describe("createPool", () => {
  it("обрыв простаивающего соединения не роняет процесс", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pool = createPool("postgres://monocloud@127.0.0.1:1/monocloud");

    expect(pool.listenerCount("error")).toBe(1);
    expect(() => pool.emit("error", new Error("terminating connection"))).not.toThrow();
    expect(log).toHaveBeenCalledOnce();

    await pool.end();
  });
});

describe("createDefaultDb", () => {
  it("на Vercel без DATABASE_URL бросает понятную ошибку", () => {
    expect(() => createDefaultDb({ VERCEL: "1" })).toThrow(
      "Не задана переменная окружения DATABASE_URL",
    );
  });
});

describe("createLocalDb", () => {
  it("при первом запросе создаёт папку данных и таблицы", async () => {
    const dataDir = path.join(await mkdtemp(path.join(tmpdir(), "monocloud-")), "pglite");
    const db = createLocalDb(dataDir);

    const { rows } = await db.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM operations",
    );

    expect(rows).toEqual([{ total: 0 }]);
    expect(existsSync(dataDir)).toBe(true);
  });

  it("повторное применение схемы не ломает существующую базу", async () => {
    const pglite = await PGlite.create();
    await applySchema(pglite);
    await pglite.query(
      "INSERT INTO users (email, handle, display_name, password_hash) VALUES ($1, $2, $2, $3)",
      ["player@monocloud.test", "player", "hash"],
    );

    await expect(applySchema(pglite)).resolves.toBeUndefined();
    const { rows } = await pglite.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM users",
    );
    expect(rows).toEqual([{ total: 1 }]);
    await pglite.close();
  });
});
