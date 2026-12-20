import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createWallet,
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
