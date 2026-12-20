import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createWallet,
  MAX_PAGE_SIZE,
  minutesLeft,
  OperationConflictError,
  UserNotFoundError,
  WELCOME_BONUS_KOP,
  type OperationInput,
  type OperationKind,
  type Wallet,
} from "../src/server/wallet";
import { createTestDb, failOnBalanceUpdate, type TestDb } from "./helpers/testDb";

let testDb: TestDb;
let wallet: Wallet;

beforeAll(async () => {
  testDb = await createTestDb();
  wallet = createWallet(testDb.db);
});

beforeEach(async () => {
  await testDb.reset();
});

afterAll(async () => {
  await testDb.close();
});

async function countOperations(): Promise<number> {
  const { rows } = await testDb.pglite.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM operations",
  );
  return rows[0]?.total ?? 0;
}

function topup(userId: string, amountKop: number, key: string): OperationInput {
  return { userId, kind: "topup", amountKop, key };
}

describe("minutesLeft", () => {
  it("100 ₽ по тарифу 0,70 ₽/мин хватает на 142 полные минуты", () => {
    expect(minutesLeft(10_000)).toBe(142);
  });

  it("приветственных 42 ₽ хватает на 60 минут", () => {
    expect(minutesLeft(4_200)).toBe(60);
  });

  it("округляет вниз на границе минуты", () => {
    expect(minutesLeft(0)).toBe(0);
    expect(minutesLeft(69)).toBe(0);
    expect(minutesLeft(70)).toBe(1);
    expect(minutesLeft(139)).toBe(1);
  });

  it("считает по переданному тарифу", () => {
    expect(minutesLeft(10_000, 50)).toBe(200);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "отклоняет некорректный баланс %s",
    (balanceKop) => {
      expect(() => minutesLeft(balanceKop)).toThrow(RangeError);
    },
  );

  it.each([0, -70, 0.5, Number.NaN])("отклоняет некорректный тариф %s", (rate) => {
    expect(() => minutesLeft(10_000, rate)).toThrow(RangeError);
  });
});

describe("getBalance", () => {
  it("у нового игрока баланс 0 копеек", async () => {
    const userId = await testDb.createUser("new@monocloud.test");

    expect(await wallet.getBalance(userId)).toBe(0);
  });

  it("для неизвестного пользователя бросает UserNotFoundError", async () => {
    await expect(wallet.getBalance("missing-user")).rejects.toBeInstanceOf(UserNotFoundError);
  });
});

describe("applyOperation", () => {
  it("зачисляет пополнение в баланс и журнал", async () => {
    const userId = await testDb.createUser("player@monocloud.test");

    const result = await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));

    expect(result.duplicate).toBe(false);
    expect(result.operation).toMatchObject({ userId, kind: "topup", amountKop: 10_000 });
    expect(result.operation.note).toBeUndefined();
    expect(Number.isNaN(Date.parse(result.operation.createdAt))).toBe(false);
    expect(await wallet.getBalance(userId)).toBe(10_000);
    expect(await countOperations()).toBe(1);
  });

  it("повтор с тем же ключом и реквизитами возвращает прежнюю операцию без зачисления", async () => {
    const userId = await testDb.createUser("player@monocloud.test");

    const first = await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));
    const second = await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));

    expect(second.duplicate).toBe(true);
    expect(second.operation).toEqual(first.operation);
    expect(await wallet.getBalance(userId)).toBe(10_000);
    expect(await countOperations()).toBe(1);
  });

  it("два одновременных уведомления об одном платеже дают одно зачисление", async () => {
    const userId = await testDb.createUser("player@monocloud.test");

    const results = await Promise.all([
      wallet.applyOperation(topup(userId, 10_000, "topup:pay-1")),
      wallet.applyOperation(topup(userId, 10_000, "topup:pay-1")),
    ]);

    expect(results.map((r) => r.duplicate).sort()).toEqual([false, true]);
    expect(await wallet.getBalance(userId)).toBe(10_000);
    expect(await countOperations()).toBe(1);
  });

  it("ключ, занятый операцией с другими реквизитами, даёт OperationConflictError", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    const otherId = await testDb.createUser("other@monocloud.test");
    await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));

    await expect(
      wallet.applyOperation(topup(userId, 20_000, "topup:pay-1")),
    ).rejects.toBeInstanceOf(OperationConflictError);
    await expect(
      wallet.applyOperation(topup(otherId, 10_000, "topup:pay-1")),
    ).rejects.toBeInstanceOf(OperationConflictError);
    await expect(
      wallet.applyOperation({ userId, kind: "bonus", amountKop: 10_000, key: "topup:pay-1" }),
    ).rejects.toBeInstanceOf(OperationConflictError);

    expect(await wallet.getBalance(userId)).toBe(10_000);
    expect(await wallet.getBalance(otherId)).toBe(0);
    expect(await countOperations()).toBe(1);
  });

  it.each([0, -100, 10.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    "отклоняет сумму %s и ничего не записывает",
    async (amountKop) => {
      const userId = await testDb.createUser("player@monocloud.test");

      await expect(
        wallet.applyOperation(topup(userId, amountKop, "topup:bad")),
      ).rejects.toBeInstanceOf(RangeError);

      expect(await wallet.getBalance(userId)).toBe(0);
      expect(await countOperations()).toBe(0);
    },
  );

  it("отклоняет пустой ключ и неизвестный тип операции", async () => {
    const userId = await testDb.createUser("player@monocloud.test");

    await expect(wallet.applyOperation(topup(userId, 10_000, "   "))).rejects.toBeInstanceOf(
      RangeError,
    );
    await expect(
      wallet.applyOperation({
        userId,
        kind: "refund" as OperationKind,
        amountKop: 10_000,
        key: "refund:1",
      }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(await countOperations()).toBe(0);
  });

  it("для неизвестного пользователя бросает UserNotFoundError и ничего не пишет", async () => {
    await expect(
      wallet.applyOperation(topup("missing-user", 10_000, "topup:pay-1")),
    ).rejects.toBeInstanceOf(UserNotFoundError);

    expect(await countOperations()).toBe(0);
  });

  it("при сбое обновления баланса откатывает запись в журнале", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    const brokenWallet = createWallet(failOnBalanceUpdate(testDb.db));

    await expect(
      brokenWallet.applyOperation(topup(userId, 10_000, "topup:pay-1")),
    ).rejects.toThrow("Соединение с базой оборвалось");

    expect(await wallet.getBalance(userId)).toBe(0);
    expect(await countOperations()).toBe(0);

    const retry = await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));
    expect(retry.duplicate).toBe(false);
    expect(await wallet.getBalance(userId)).toBe(10_000);
  });
});

describe("ограничения базы", () => {
  it("CHECK не даёт балансу уйти ниже нуля", async () => {
    const userId = await testDb.createUser("player@monocloud.test");

    await expect(
      testDb.pglite.query("UPDATE users SET balance_kop = -1 WHERE id = $1", [userId]),
    ).rejects.toMatchObject({ code: "23514" });

    expect(await wallet.getBalance(userId)).toBe(0);
  });
});

describe("grantWelcomeBonus", () => {
  it("начисляет новому игроку 42 ₽ с пометкой «60 минут»", async () => {
    const userId = await testDb.createUser("new@monocloud.test");

    const bonus = await wallet.grantWelcomeBonus(userId);

    expect(bonus).toMatchObject({
      userId,
      kind: "bonus",
      amountKop: WELCOME_BONUS_KOP,
      note: "60 минут",
    });
    const balance = await wallet.getBalance(userId);
    expect(balance).toBe(4_200);
    expect(minutesLeft(balance)).toBe(60);
  });

  it("повторное открытие кабинета оставляет бонус прежним", async () => {
    const userId = await testDb.createUser("new@monocloud.test");

    const first = await wallet.grantWelcomeBonus(userId);
    const second = await wallet.grantWelcomeBonus(userId);

    expect(second).toEqual(first);
    expect(await wallet.getBalance(userId)).toBe(4_200);
    expect(await countOperations()).toBe(1);
  });

  it("два одновременных открытия кабинета дают один бонус", async () => {
    const userId = await testDb.createUser("new@monocloud.test");

    await Promise.all([wallet.grantWelcomeBonus(userId), wallet.grantWelcomeBonus(userId)]);

    expect(await wallet.getBalance(userId)).toBe(4_200);
    expect(await countOperations()).toBe(1);
  });

  it("для неизвестного пользователя бросает UserNotFoundError", async () => {
    await expect(wallet.grantWelcomeBonus("missing-user")).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });
});

describe("listOperations", () => {
  it("для пустого журнала возвращает пустой массив", async () => {
    const userId = await testDb.createUser("empty@monocloud.test");

    expect(await wallet.listOperations(userId)).toEqual([]);
  });

  it("ставит новые операции сверху, бонус идёт отдельной строкой", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    await wallet.grantWelcomeBonus(userId);
    await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));

    const list = await wallet.listOperations(userId);

    expect(list.map((op) => [op.kind, op.amountKop, op.note])).toEqual([
      ["topup", 10_000, undefined],
      ["bonus", 4_200, "60 минут"],
    ]);
  });

  it("при одинаковом времени упорядочивает по id, в том числе через курсор", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    await testDb.pglite.query(
      `INSERT INTO operations (user_id, kind, amount_kop, key, created_at)
       VALUES ($1, 'topup', 100, 'same:a', $2), ($1, 'topup', 200, 'same:b', $2)`,
      [userId, "2026-11-02T10:00:00Z"],
    );

    const list = await wallet.listOperations(userId);
    const firstPage = await wallet.listOperations(userId, { limit: 1 });
    const nextPage = await wallet.listOperations(userId, { limit: 1, cursor: firstPage[0]?.id });

    expect(list.map((op) => op.amountKop)).toEqual([200, 100]);
    expect(firstPage.map((op) => op.amountKop)).toEqual([200]);
    expect(nextPage.map((op) => op.amountKop)).toEqual([100]);
  });

  it("отдаёт журнал порциями по курсору без пропусков и повторов", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    for (let i = 1; i <= 5; i += 1) {
      await wallet.applyOperation(topup(userId, i * 10_000, `topup:pay-${i}`));
    }

    const pages: number[][] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await wallet.listOperations(userId, { limit: 2, cursor });
      if (page.length === 0) {
        break;
      }
      pages.push(page.map((op) => op.amountKop / 10_000));
      cursor = page.at(-1)?.id;
    }

    expect(pages).toEqual([[5, 4], [3, 2], [1]]);
  });

  it("показывает только операции своего игрока", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    const otherId = await testDb.createUser("other@monocloud.test");
    await wallet.applyOperation(topup(userId, 10_000, "topup:pay-1"));
    await wallet.applyOperation(topup(otherId, 20_000, "topup:pay-2"));

    const list = await wallet.listOperations(userId);

    expect(list).toHaveLength(1);
    expect(list[0]?.userId).toBe(userId);
  });

  it.each([0, MAX_PAGE_SIZE + 1, 1.5, Number.NaN])("отклоняет лимит %s", async (limit) => {
    const userId = await testDb.createUser("player@monocloud.test");

    await expect(wallet.listOperations(userId, { limit })).rejects.toBeInstanceOf(RangeError);
  });

  it("принимает граничные лимиты 1 и 100", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    await wallet.grantWelcomeBonus(userId);

    expect(await wallet.listOperations(userId, { limit: 1 })).toHaveLength(1);
    expect(await wallet.listOperations(userId, { limit: MAX_PAGE_SIZE })).toHaveLength(1);
  });

  it("отклоняет курсор неверного формата, чужой или несуществующий", async () => {
    const userId = await testDb.createUser("player@monocloud.test");
    const otherId = await testDb.createUser("other@monocloud.test");
    const { operation: foreign } = await wallet.applyOperation(
      topup(otherId, 10_000, "topup:pay-1"),
    );

    for (const cursor of ["abc", "0", "-1", "1.5", "", "999999", foreign.id]) {
      await expect(wallet.listOperations(userId, { cursor })).rejects.toBeInstanceOf(RangeError);
    }
  });
});
