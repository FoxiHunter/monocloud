"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  authenticate,
  createSession,
  EmailTakenError,
  registerUser,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  ValidationError,
} from "../../server/auth";
import type { FormState } from "./formState";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

async function isLocalHost(): Promise<boolean> {
  const host = (await headers()).get("host") ?? "";
  return LOCAL_HOSTS.some((name) => host === name || host.startsWith(`${name}:`));
}

async function startSession(userId: string): Promise<void> {
  const token = await createSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: !(await isLocalHost()),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export async function login(_state: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const user = await authenticate(email, field(form, "password"));
  if (user === null) {
    return { error: "Неверный email или пароль", email };
  }
  await startSession(user.id);
  redirect("/dashboard");
}

export async function register(_state: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const handle = field(form, "handle");
  let userId: string;
  try {
    const user = await registerUser({ email, handle, password: field(form, "password") });
    userId = user.id;
  } catch (error) {
    if (error instanceof ValidationError || error instanceof EmailTakenError) {
      return { error: error.message, email, handle };
    }
    throw error;
  }
  await startSession(userId);
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/auth/login");
}
