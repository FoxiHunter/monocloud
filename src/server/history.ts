import type { Operation, Wallet } from "./wallet";

export const HISTORY_PAGE_SIZE = 10;

export type HistoryPage = {
  operations: Operation[];
  nextCursor: string | null;
};

export async function loadHistoryPage(
  listOperations: Wallet["listOperations"],
  userId: string,
  cursor?: string,
  pageSize: number = HISTORY_PAGE_SIZE,
): Promise<HistoryPage | null> {
  let found: Operation[];
  try {
    found = await listOperations(userId, { limit: pageSize + 1, cursor });
  } catch (error) {
    if (cursor !== undefined && error instanceof RangeError) {
      return null;
    }
    throw error;
  }
  const operations = found.slice(0, pageSize);
  const last = operations.at(-1);
  const hasMore = found.length > pageSize && last !== undefined;
  return { operations, nextCursor: hasMore ? last.id : null };
}
