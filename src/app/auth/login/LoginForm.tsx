"use client";

import Link from "next/link";
import { useActionState } from "react";

import { login } from "../actions";
import { initialFormState } from "../formState";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initialFormState);

  return (
    <form action={action} className="card form">
      <h1>Вход в MonoCloud</h1>
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
        />
      </label>
      <label>
        Пароль
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Входим…" : "Войти"}
      </button>
      <p className="hint">
        Нет аккаунта? <Link href="/auth/register">Зарегистрироваться</Link>
      </p>
    </form>
  );
}
