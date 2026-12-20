import { getDb, type Db, type Queryable } from "./db";

export type OperationKind = "topup" | "bonus";

export type Operation = {
  id: string;
  userId: string;
  kind: OperationKind;
  amountKop: number;
  note?: string;
  createdAt: string;
};

export type OperationInput = {
  userId: string;
  kind: OperationKind;
  amountKop: number;
  key: string;
  note?: string;
};

export type ApplyResult = {
  operation: Operation;
  duplicate: boolean;
};

export type ListOptions = {
  limit?: number;
  cursor?: string;
};

export type Wallet = {
  getBalance(userId: string): Promise<number>;
  grantWelcomeBonus(userId: string): Promise<Operation>;
  applyOperation(op: OperationInput): Promise<ApplyResult>;
  listOperations(userId: string, opts?: ListOptions): Promise<Operation[]>;
};

export const DEFAULT_RATE_KOP_PER_MIN = 70;
export const WELCOME_BONUS_KOP = 4_200;
export const WELCOME_BONUS_NOTE = "60 минут";
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

const OPERATION_KINDS: readonly OperationKind[] = ["topup", "bonus"];
const OPERATION_COLUMNS = "id, user_id, kind, amount_kop, note, created_at";
const FOREIGN_KEY_VIOLATION = "23503";
const CURSOR_PATTERN = /^[1-9][0-9]{0,17}$/;

type OperationRow = {
  id: string | number;
  user_id: string;
  kind: OperationKind;
  amount_kop: string | number;
  note: string | null;
  created_at: Date;
};

export class UserNotFoundError extends Error {
  constructor(readonly userId: string) {
    super(`Пользователь не найден: ${userId}`);
    this.name = "UserNotFoundError";
  }
}

export class OperationConflictError extends Error {
  constructor(readonly key: string) {
    super(`Ключ ${key} уже занят операцией с другими реквизитами`);
    this.name = "OperationConflictError";
  }
}

export function minutesLeft(
  balanceKop: number,
  rateKopPerMin: number = DEFAULT_RATE_KOP_PER_MIN,
): number {
  if (!Number.isSafeInteger(balanceKop) || balanceKop < 0) {
    throw new RangeError(`Баланс должен быть целым неотрицательным числом копеек: ${balanceKop}`);
  }
  if (!Number.isSafeInteger(rateKopPerMin) || rateKopPerMin <= 0) {
    throw new RangeError(`Тариф должен быть целым положительным числом копеек: ${rateKopPerMin}`);
  }
  return Math.floor(balanceKop / rateKopPerMin);
}

function toOperation(row: OperationRow): Operation {
  return {
    id: String(row.id),
    userId: row.user_id,
    kind: row.kind,
    amountKop: Number(row.amount_kop),
    ...(row.note === null ? {} : { note: row.note }),
    createdAt: row.created_at.toISOString(),
  };
}

function validateOperation(op: OperationInput): void {
  if (!OPERATION_KINDS.includes(op.kind)) {
    throw new RangeError(`Неизвестный тип операции: ${op.kind}`);
  }
  if (!Number.isSafeInteger(op.amountKop) || op.amountKop <= 0) {
    throw new RangeError(`Сумма должна быть целым положительным числом копеек: ${op.amountKop}`);
  }
  if (typeof op.key !== "string" || op.key.trim() === "") {
    throw new RangeError("Ключ операции не может быть пустым");
  }
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === FOREIGN_KEY_VIOLATION
  );
}

function sameDetails(row: OperationRow, op: OperationInput): boolean {
  return (
    row.user_id === op.userId &&
    row.kind === op.kind &&
    Number(row.amount_kop) === op.amountKop
  );
}

async function insertOperation(
  tx: Queryable,
  op: OperationInput,
): Promise<OperationRow | undefined> {
  try {
    const { rows } = await tx.query<OperationRow>(
      `INSERT INTO operations (user_id, kind, amount_kop, key, note)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (key) DO NOTHING
       RETURNING ${OPERATION_COLUMNS}`,
      [op.userId, op.kind, op.amountKop, op.key, op.note ?? null],
    );
    return rows[0];
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new UserNotFoundError(op.userId);
    }
    throw error;
  }
}

export function createWallet(db: Db): Wallet {
  async function getBalance(userId: string): Promise<number> {
    const { rows } = await db.query<{ balance_kop: string | number }>(
      "SELECT balance_kop FROM users WHERE id = $1",
      [userId],
    );
    const row = rows[0];
    if (row === undefined) {
      throw new UserNotFoundError(userId);
    }
    return Number(row.balance_kop);
  }

  async function applyOperation(op: OperationInput): Promise<ApplyResult> {
    validateOperation(op);
    return db.transaction(async (tx) => {
      const inserted = await insertOperation(tx, op);
      if (inserted !== undefined) {
        await tx.query("UPDATE users SET balance_kop = balance_kop + $2 WHERE id = $1", [
          op.userId,
          op.amountKop,
        ]);
        return { operation: toOperation(inserted), duplicate: false };
      }

      const { rows } = await tx.query<OperationRow>(
        `SELECT ${OPERATION_COLUMNS} FROM operations WHERE key = $1`,
        [op.key],
      );
      const existing = rows[0];
      if (existing === undefined) {
        throw new Error(`Операция с ключом ${op.key} не найдена после конфликта`);
      }
      if (!sameDetails(existing, op)) {
        throw new OperationConflictError(op.key);
      }
      return { operation: toOperation(existing), duplicate: true };
    });
  }

  async function grantWelcomeBonus(userId: string): Promise<Operation> {
    const { operation } = await applyOperation({
      userId,
      kind: "bonus",
      amountKop: WELCOME_BONUS_KOP,
      key: `welcome:${userId}`,
      note: WELCOME_BONUS_NOTE,
    });
    return operation;
  }

  async function listOperations(userId: string, opts: ListOptions = {}): Promise<Operation[]> {
    const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new RangeError(`Лимит должен быть целым числом от 1 до ${MAX_PAGE_SIZE}: ${limit}`);
    }

    if (opts.cursor === undefined) {
      const { rows } = await db.query<OperationRow>(
        `SELECT ${OPERATION_COLUMNS} FROM operations
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [userId, limit],
      );
      return rows.map(toOperation);
    }

    const cursor = opts.cursor;
    if (!CURSOR_PATTERN.test(cursor)) {
      throw new RangeError(`Некорректный курсор: ${cursor}`);
    }
    const { rows: anchor } = await db.query(
      "SELECT 1 FROM operations WHERE id = $1 AND user_id = $2",
      [cursor, userId],
    );
    if (anchor.length === 0) {
      throw new RangeError(`Курсор не найден в журнале игрока: ${cursor}`);
    }

    const { rows } = await db.query<OperationRow>(
      `SELECT ${OPERATION_COLUMNS} FROM operations
       WHERE user_id = $1
         AND (created_at, id) < (SELECT created_at, id FROM operations WHERE id = $2)
       ORDER BY created_at DESC, id DESC
       LIMIT $3`,
      [userId, cursor, limit],
    );
    return rows.map(toOperation);
  }

  return { getBalance, grantWelcomeBonus, applyOperation, listOperations };
}

let defaultWallet: Wallet | undefined;

function wallet(): Wallet {
  defaultWallet ??= createWallet(getDb());
  return defaultWallet;
}

export function getBalance(userId: string): Promise<number> {
  return wallet().getBalance(userId);
}

export function grantWelcomeBonus(userId: string): Promise<Operation> {
  return wallet().grantWelcomeBonus(userId);
}

export function applyOperation(op: OperationInput): Promise<ApplyResult> {
  return wallet().applyOperation(op);
}

export function listOperations(userId: string, opts?: ListOptions): Promise<Operation[]> {
  return wallet().listOperations(userId, opts);
}
