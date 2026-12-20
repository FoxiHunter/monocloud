"use client";

import Link from "next/link";
import { useActionState } from "react";

import {
  MAX_HANDLE_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_HANDLE_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../../../lib/authRules";
import { register } from "../actions";
import { initialFormState } from "../formState";

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, initialFormState);

  return (
    <form action={action} className="card form">
      <h1>Регистрация</h1>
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
        Никнейм
        <input
          name="handle"
          autoComplete="username"
          required
          minLength={MIN_HANDLE_LENGTH}
          maxLength={MAX_HANDLE_LENGTH}
          defaultValue={state.handle}
        />
      </label>
      <label>
        Пароль
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          maxLength={MAX_PASSWORD_LENGTH}
        />
      </label>
      <p className="hint">Пароль не короче {MIN_PASSWORD_LENGTH} символов.</p>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Создаём аккаунт…" : "Создать аккаунт"}
      </button>
      <p className="hint">
        Уже есть аккаунт? <Link href="/auth/login">Войти</Link>
      </p>
    </form>
  );
}
