import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { loadHistoryPage } from "../src/server/history";
import { createWallet, MAX_PAGE_SIZE, type Wallet } from "../src/server/wallet";
import { createTestDb, type TestDb } from "./helpers/testDb";

let testDb: TestDb;
let wallet: Wallet;
let userId: string;

beforeAll(async () => {
  testDb = await createTestDb();
  wallet = createWallet(testDb.db);
});

beforeEach(async () => {
  await testDb.reset();
  userId = await testDb.createUser("player@monocloud.test");
});

afterAll(async () => {
  await testDb.close();
});

async function addTopups(count: number): Promise<void> {
  for (let i = 1; i <= count; i += 1) {
    await wallet.applyOperation({
      userId,
      kind: "topup",
      amountKop: i * 100,
      key: `topup:pay-${i}`,
    });
  }
}

describe("loadHistoryPage", () => {
  it("для пустого журнала отдаёт пустую порцию без продолжения", async () => {
    expect(await loadHistoryPage(wallet.listOperations, userId)).toEqual({
      operations: [],
      nextCursor: null,
    });
  });

  it("ровно одна полная порция не предлагает продолжение", async () => {
    await addTopups(3);

    const page = await loadHistoryPage(wallet.listOperations, userId, undefined, 3);

    expect(page?.operations).toHaveLength(3);
    expect(page?.nextCursor).toBeNull();
  });

  it("листает журнал по nextCursor без пропусков и повторов", async () => {
    await addTopups(7);

    const pages: number[][] = [];
    let cursor: string | undefined;
    do {
      const page = await loadHistoryPage(wallet.listOperations, userId, cursor, 3);
      pages.push(page?.operations.map((op) => op.amountKop / 100) ?? []);
      cursor = page?.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(pages).toEqual([[7, 6, 5], [4, 3, 2], [1]]);
  });

  it.each(["abc", "", "999999"])("для некорректного курсора %j возвращает null", async (cursor) => {
    await addTopups(1);

    expect(await loadHistoryPage(wallet.listOperations, userId, cursor)).toBeNull();
  });

  it("ошибку размера порции без курсора не прячет", async () => {
    await expect(
      loadHistoryPage(wallet.listOperations, userId, undefined, MAX_PAGE_SIZE),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
