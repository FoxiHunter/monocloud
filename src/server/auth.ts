import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  MAX_HANDLE_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_HANDLE_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../lib/authRules";
import { getDb, type Db } from "./db";

export type User = {
  id: string;
  email: string;
  handle: string;
  displayName: string;
};

export type RegistrationInput = {
  email: string;
  handle: string;
  password: string;
};

export type Auth = {
  registerUser(input: RegistrationInput): Promise<User>;
  authenticate(email: string, password: string): Promise<User | null>;
  createSession(userId: string): Promise<string>;
  getUserBySessionToken(token: string | undefined): Promise<User | null>;
  getSessionUser(req: Request): Promise<User | null>;
  requireUser(req: Request): Promise<User>;
};

export const SESSION_COOKIE = "monocloud_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const SCRYPT_COST = 16_384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELISM = 1;
const KEY_LENGTH = 64;
const MIN_SECRET_LENGTH = 32;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HANDLE_PATTERN = new RegExp(
  `^[\\p{L}\\p{N}_-]{${MIN_HANDLE_LENGTH},${MAX_HANDLE_LENGTH}}$`,
  "u",
);
const USER_COLUMNS = "id, email, handle, display_name";

type UserRow = {
  id: string;
  email: string;
  handle: string;
  display_name: string;
};

export class UnauthorizedError extends Error {
  constructor() {
    super("Нужно войти в аккаунт");
    this.name = "UnauthorizedError";
  }
}

export class EmailTakenError extends Error {
  constructor(readonly email: string) {
    super("Аккаунт с таким email уже есть");
    this.name = "EmailTakenError";
  }
}

export class ValidationError extends Error {
  constructor(
    readonly field: "email" | "handle" | "password",
    message: string,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  cost: number,
  blockSize: number,
  parallelism: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      { N: cost, r: blockSize, p: parallelism },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(
    password,
    salt,
    KEY_LENGTH,
    SCRYPT_COST,
    SCRYPT_BLOCK_SIZE,
    SCRYPT_PARALLELISM,
  );
  return [
    "scrypt",
    SCRYPT_COST,
    SCRYPT_BLOCK_SIZE,
    SCRYPT_PARALLELISM,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, cost, blockSize, parallelism, salt, key, ...rest] = stored.split("$");
  if (scheme !== "scrypt" || salt === undefined || key === undefined || rest.length > 0) {
    return false;
  }
  const params = [cost, blockSize, parallelism].map(Number);
  const [n, r, p] = params;
  if (n === undefined || r === undefined || p === undefined) {
    return false;
  }
  if (!params.every((value) => Number.isSafeInteger(value) && value > 0)) {
    return false;
  }
  const expected = Buffer.from(key, "base64");
  if (expected.length === 0) {
    return false;
  }
  const actual = await deriveKey(password, Buffer.from(salt, "base64"), expected.length, n, r, p);
  return timingSafeEqual(actual, expected);
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function createSessionToken(
  userId: string,
  secret: string,
  issuedAt: number = nowSeconds(),
): string {
  const payload = `${Buffer.from(userId).toString("base64url")}.${issuedAt + SESSION_TTL_SECONDS}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(
  token: string | undefined,
  secret: string,
  now: number = nowSeconds(),
): string | null {
  if (!token) {
    return null;
  }
  const [encodedId, expires, signature, ...rest] = token.split(".");
  if (!encodedId || !expires || !signature || rest.length > 0) {
    return null;
  }
  if (!sameText(signature, sign(`${encodedId}.${expires}`, secret))) {
    return null;
  }
  const expiresAt = Number(expires);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) {
    return null;
  }
  const userId = Buffer.from(encodedId, "base64url").toString("utf8");
  return userId === "" ? null : userId;
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(value.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export type SessionCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
};

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export function isLocalHost(host: string | null): boolean {
  if (!host) {
    return false;
  }
  return LOCAL_HOSTS.some((name) => host === name || host.startsWith(`${name}:`));
}

export function sessionCookieOptions(host: string | null): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: !isLocalHost(host),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateRegistration(input: RegistrationInput): RegistrationInput {
  const email = normalizeEmail(input.email);
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ValidationError("email", "Введите email в формате name@example.com");
  }
  const handle = input.handle.trim();
  if (!HANDLE_PATTERN.test(handle)) {
    throw new ValidationError(
      "handle",
      `Никнейм: от ${MIN_HANDLE_LENGTH} до ${MAX_HANDLE_LENGTH} символов, буквы, цифры, дефис и подчёркивание`,
    );
  }
  const length = input.password.length;
  if (length < MIN_PASSWORD_LENGTH || length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(
      "password",
      `Пароль должен быть длиной от ${MIN_PASSWORD_LENGTH} до ${MAX_PASSWORD_LENGTH} символов`,
    );
  }
  return { email, handle, password: input.password };
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    handle: row.handle,
    displayName: row.display_name,
  };
}

let dummyHash: Promise<string> | undefined;

function hashForMissingUser(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}

export function createAuth(db: Db, getSecret: () => Promise<string>): Auth {
  async function registerUser(input: RegistrationInput): Promise<User> {
    const valid = validateRegistration(input);
    const passwordHash = await hashPassword(valid.password);
    const { rows } = await db.query<UserRow>(
      `INSERT INTO users (email, handle, display_name, password_hash)
       VALUES ($1, $2, $2, $3)
       ON CONFLICT (email) DO NOTHING
       RETURNING ${USER_COLUMNS}`,
      [valid.email, valid.handle, passwordHash],
    );
    const row = rows[0];
    if (row === undefined) {
      throw new EmailTakenError(valid.email);
    }
    return toUser(row);
  }

  async function authenticate(email: string, password: string): Promise<User | null> {
    if (password.length > MAX_PASSWORD_LENGTH) {
      return null;
    }
    const { rows } = await db.query<UserRow & { password_hash: string }>(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
      [normalizeEmail(email)],
    );
    const row = rows[0];
    if (row === undefined) {
      await verifyPassword(password, await hashForMissingUser());
      return null;
    }
    return (await verifyPassword(password, row.password_hash)) ? toUser(row) : null;
  }

  async function createSession(userId: string): Promise<string> {
    return createSessionToken(userId, await getSecret());
  }

  async function getUserBySessionToken(token: string | undefined): Promise<User | null> {
    const userId = readSessionToken(token, await getSecret());
    if (userId === null) {
      return null;
    }
    const { rows } = await db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [
      userId,
    ]);
    const row = rows[0];
    return row === undefined ? null : toUser(row);
  }

  async function getSessionUser(req: Request): Promise<User | null> {
    return getUserBySessionToken(readCookie(req.headers.get("cookie"), SESSION_COOKIE));
  }

  async function requireUser(req: Request): Promise<User> {
    const user = await getSessionUser(req);
    if (user === null) {
      throw new UnauthorizedError();
    }
    return user;
  }

  return {
    registerUser,
    authenticate,
    createSession,
    getUserBySessionToken,
    getSessionUser,
    requireUser,
  };
}

export type SecretStore = {
  createIfMissing(secret: string): Promise<void>;
  read(): Promise<string>;
};

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

const localSecretStore: SecretStore = {
  async createIfMissing(secret) {
    await mkdir(path.join(process.cwd(), ".data"), { recursive: true });
    try {
      await writeFile(path.join(process.cwd(), ".data", "session-secret"), secret, {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if (!hasCode(error, "EEXIST")) {
        throw error;
      }
    }
  },
  async read() {
    return readFile(path.join(process.cwd(), ".data", "session-secret"), "utf8");
  },
};

export async function loadSessionSecret(
  env: Record<string, string | undefined> = process.env,
  store: SecretStore = localSecretStore,
): Promise<string> {
  const fromEnv = env.SESSION_SECRET;
  if (fromEnv) {
    if (fromEnv.length < MIN_SECRET_LENGTH) {
      throw new Error(`SESSION_SECRET должен быть не короче ${MIN_SECRET_LENGTH} символов`);
    }
    return fromEnv;
  }
  if (env.VERCEL) {
    throw new Error("Не задана переменная окружения SESSION_SECRET");
  }
  await store.createIfMissing(randomBytes(32).toString("hex"));
  const secret = (await store.read()).trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error("Локальный секрет сессии в .data/session-secret повреждён");
  }
  return secret;
}

let defaultSecret: Promise<string> | undefined;

function sessionSecret(): Promise<string> {
  defaultSecret ??= loadSessionSecret().catch((error: unknown) => {
    defaultSecret = undefined;
    throw error;
  });
  return defaultSecret;
}

let defaultAuth: Auth | undefined;

function auth(): Auth {
  defaultAuth ??= createAuth(getDb(), sessionSecret);
  return defaultAuth;
}

export function registerUser(input: RegistrationInput): Promise<User> {
  return auth().registerUser(input);
}

export function authenticate(email: string, password: string): Promise<User | null> {
  return auth().authenticate(email, password);
}

export function createSession(userId: string): Promise<string> {
  return auth().createSession(userId);
}

export function getUserBySessionToken(token: string | undefined): Promise<User | null> {
  return auth().getUserBySessionToken(token);
}

export function getSessionUser(req: Request): Promise<User | null> {
  return auth().getSessionUser(req);
}

export function requireUser(req: Request): Promise<User> {
  return auth().requireUser(req);
}
