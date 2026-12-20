import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createAuth,
  createSessionToken,
  EmailTakenError,
  hashPassword,
  loadSessionSecret,
  readCookie,
  readSessionToken,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  sessionCookieOptions,
  UnauthorizedError,
  ValidationError,
  verifyPassword,
  type Auth,
  type SecretStore,
} from "../src/server/auth";
import { MAX_PASSWORD_LENGTH } from "../src/lib/authRules";
import { createTestDb, type TestDb } from "./helpers/testDb";

const SECRET = "test-secret-for-monocloud-sessions-0001";
const OTHER_SECRET = "another-secret-for-monocloud-sessions-02";
const NOW = 1_800_000_000;

let testDb: TestDb;
let auth: Auth;

beforeAll(async () => {
  testDb = await createTestDb();
  auth = createAuth(testDb.db, async () => SECRET);
});

beforeEach(async () => {
  await testDb.reset();
});

afterAll(async () => {
  await testDb.close();
});

function memoryStore(initial?: string): SecretStore & { writes(): number } {
  let value = initial;
  let writes = 0;
  return {
    async createIfMissing(secret) {
      if (value === undefined) {
        value = secret;
        writes += 1;
      }
    },
    async read() {
      if (value === undefined) {
        throw new Error("Секрет не создан");
      }
      return value;
    },
    writes: () => writes,
  };
}

function requestWithCookie(cookie?: string): Request {
  return new Request("http://localhost/dashboard", {
    headers: cookie === undefined ? {} : { cookie },
  });
}

describe("hashPassword и verifyPassword", () => {
  it("принимает верный пароль и отклоняет неверный", async () => {
    const stored = await hashPassword("correct horse");

    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("correct hors", stored)).toBe(false);
  });

  it("не хранит пароль открытым текстом и солит каждый хэш", async () => {
    const first = await hashPassword("correct horse");
    const second = await hashPassword("correct horse");

    expect(first).not.toContain("correct horse");
    expect(first.startsWith("scrypt$")).toBe(true);
    expect(first).not.toBe(second);
  });

  it.each(["", "plain-text", "scrypt$1$8$1$salt", "md5$1$8$1$c2FsdA==$a2V5", "scrypt$x$8$1$c2FsdA==$a2V5"])(
    "отклоняет повреждённый хэш %j",
    async (stored) => {
      expect(await verifyPassword("correct horse", stored)).toBe(false);
    },
  );
});

describe("токен сессии", () => {
  it("возвращает userId из свежего токена", () => {
    const token = createSessionToken("user-1", SECRET, NOW);

    expect(readSessionToken(token, SECRET, NOW + 60)).toBe("user-1");
  });

  it("истекает через 7 дней", () => {
    const token = createSessionToken("user-1", SECRET, NOW);

    expect(readSessionToken(token, SECRET, NOW + SESSION_TTL_SECONDS - 1)).toBe("user-1");
    expect(readSessionToken(token, SECRET, NOW + SESSION_TTL_SECONDS)).toBeNull();
  });

  it("отклоняет подделанный id, срок и чужой ключ", () => {
    const token = createSessionToken("user-1", SECRET, NOW);
    const [, expires, signature] = token.split(".");
    const forgedId = `${Buffer.from("user-2").toString("base64url")}.${expires}.${signature}`;
    const forgedExpiry = token.replace(`.${expires}.`, `.${Number(expires) + 1_000_000}.`);

    expect(readSessionToken(forgedId, SECRET, NOW)).toBeNull();
    expect(readSessionToken(forgedExpiry, SECRET, NOW)).toBeNull();
    expect(readSessionToken(token, OTHER_SECRET, NOW)).toBeNull();
  });

  it.each([undefined, "", "abc", "a.b", "a.b.c.d", "..."])("отклоняет мусор %j", (token) => {
    expect(readSessionToken(token, SECRET, NOW)).toBeNull();
  });
});

describe("readCookie", () => {
  it("находит нужную cookie среди нескольких", () => {
    expect(readCookie(`theme=dark; ${SESSION_COOKIE}=abc.123.sig; lang=ru`, SESSION_COOKIE)).toBe(
      "abc.123.sig",
    );
  });

  it("возвращает undefined без заголовка и без нужной cookie", () => {
    expect(readCookie(null, SESSION_COOKIE)).toBeUndefined();
    expect(readCookie("theme=dark", SESSION_COOKIE)).toBeUndefined();
    expect(readCookie(`${SESSION_COOKIE}=%E0%A4%A`, SESSION_COOKIE)).toBeUndefined();
  });
});

describe("registerUser", () => {
  it("создаёт игрока и приводит email к нижнему регистру", async () => {
    const user = await auth.registerUser({
      email: "  Player@MonoCloud.Test ",
      handle: "foxi_hunter",
      password: "correct horse",
    });

    expect(user).toMatchObject({
      email: "player@monocloud.test",
      handle: "foxi_hunter",
      displayName: "foxi_hunter",
    });
    const { rows } = await testDb.pglite.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [user.id],
    );
    expect(rows[0]?.password_hash).not.toContain("correct horse");
  });

  it("второй аккаунт с тем же email даёт EmailTakenError", async () => {
    await auth.registerUser({
      email: "player@monocloud.test",
      handle: "player",
      password: "correct horse",
    });

    await expect(
      auth.registerUser({
        email: "PLAYER@monocloud.test",
        handle: "other",
        password: "another pass",
      }),
    ).rejects.toBeInstanceOf(EmailTakenError);
  });

  it.each([
    ["email", { email: "not-an-email", handle: "player", password: "correct horse" }],
    ["handle", { email: "a@monocloud.test", handle: "ab", password: "correct horse" }],
    ["handle", { email: "a@monocloud.test", handle: "bad nick!", password: "correct horse" }],
    ["password", { email: "a@monocloud.test", handle: "player", password: "1234567" }],
    ["password", { email: "a@monocloud.test", handle: "player", password: "x".repeat(129) }],
  ])("отклоняет некорректное поле %s", async (field, input) => {
    const error = await auth.registerUser(input).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).field).toBe(field);
  });

  it("принимает граничные значения: никнейм из 3 букв и пароль из 8 символов", async () => {
    const user = await auth.registerUser({
      email: "edge@monocloud.test",
      handle: "Фокс",
      password: "12345678",
    });

    expect(user.handle).toBe("Фокс");
  });
});

describe("authenticate", () => {
  beforeEach(async () => {
    await auth.registerUser({
      email: "player@monocloud.test",
      handle: "player",
      password: "correct horse",
    });
  });

  it("пускает с верным паролем независимо от регистра email", async () => {
    const user = await auth.authenticate("PLAYER@monocloud.test", "correct horse");

    expect(user?.email).toBe("player@monocloud.test");
  });

  it("не пускает с неверным паролем и с неизвестным email", async () => {
    expect(await auth.authenticate("player@monocloud.test", "wrong horse")).toBeNull();
    expect(await auth.authenticate("ghost@monocloud.test", "correct horse")).toBeNull();
  });

  it("пускает с паролем максимальной длины и сразу отклоняет более длинный", async () => {
    const longest = "x".repeat(MAX_PASSWORD_LENGTH);
    await auth.registerUser({ email: "long@monocloud.test", handle: "long", password: longest });

    expect(await auth.authenticate("long@monocloud.test", longest)).not.toBeNull();
    expect(await auth.authenticate("long@monocloud.test", `${longest}x`)).toBeNull();
    expect(await auth.authenticate("long@monocloud.test", "x".repeat(1_000_000))).toBeNull();
  });
});

describe("sessionCookieOptions", () => {
  it("всегда ставит HttpOnly, SameSite=Lax и срок 7 дней", () => {
    expect(sessionCookieOptions("monocloud.vercel.app")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
  });

  it.each(["localhost", "localhost:3000", "127.0.0.1:3000", "[::1]:3000"])(
    "на локальном хосте %s отключает Secure",
    (host) => {
      expect(sessionCookieOptions(host).secure).toBe(false);
    },
  );

  it.each([null, "", "monocloud.vercel.app", "localhost.example.com", "127.0.0.10:3000"])(
    "на остальных хостах (%j) оставляет Secure",
    (host) => {
      expect(sessionCookieOptions(host).secure).toBe(true);
    },
  );
});

describe("getSessionUser и requireUser", () => {
  it("по cookie сессии возвращает профиль игрока", async () => {
    const user = await auth.registerUser({
      email: "player@monocloud.test",
      handle: "player",
      password: "correct horse",
    });
    const token = await auth.createSession(user.id);

    expect(await auth.getSessionUser(requestWithCookie(`${SESSION_COOKIE}=${token}`))).toEqual(
      user,
    );
    expect(await auth.requireUser(requestWithCookie(`${SESSION_COOKIE}=${token}`))).toEqual(user);
  });

  it("без cookie, с просроченной cookie и для удалённого игрока возвращает null", async () => {
    const user = await auth.registerUser({
      email: "player@monocloud.test",
      handle: "player",
      password: "correct horse",
    });
    const realNow = Math.floor(Date.now() / 1000);
    const expired = createSessionToken(user.id, SECRET, realNow - SESSION_TTL_SECONDS - 1);
    const orphan = createSessionToken("deleted-user", SECRET);

    expect(await auth.getSessionUser(requestWithCookie())).toBeNull();
    expect(await auth.getSessionUser(requestWithCookie(`${SESSION_COOKIE}=${expired}`))).toBeNull();
    expect(await auth.getSessionUser(requestWithCookie(`${SESSION_COOKIE}=${orphan}`))).toBeNull();
  });

  it("requireUser без сессии бросает UnauthorizedError", async () => {
    await expect(auth.requireUser(requestWithCookie())).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe("loadSessionSecret", () => {
  it("берёт SESSION_SECRET из окружения и отклоняет слишком короткий", async () => {
    expect(await loadSessionSecret({ SESSION_SECRET: SECRET })).toBe(SECRET);
    await expect(loadSessionSecret({ SESSION_SECRET: "short" })).rejects.toThrow("не короче 32");
  });

  it("на Vercel без SESSION_SECRET бросает понятную ошибку", async () => {
    await expect(loadSessionSecret({ VERCEL: "1" })).rejects.toThrow(
      "Не задана переменная окружения SESSION_SECRET",
    );
  });

  it("локально создаёт секрет один раз и дальше читает тот же", async () => {
    const store = memoryStore();

    const first = await loadSessionSecret({}, store);
    const second = await loadSessionSecret({}, store);

    expect(first).toHaveLength(64);
    expect(second).toBe(first);
    expect(store.writes()).toBe(1);
  });

  it("повреждённый локальный секрет даёт понятную ошибку", async () => {
    const store = memoryStore("short");

    await expect(loadSessionSecret({}, store)).rejects.toThrow("повреждён");
  });
});
