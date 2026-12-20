import { cookies } from "next/headers";

import { getUserBySessionToken, SESSION_COOKIE, type User } from "../server/auth";

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getUserBySessionToken(token);
}
