import { redirect } from "next/navigation";

import { currentUser } from "../../session";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await currentUser()) {
    redirect("/dashboard");
  }

  return (
    <main className="auth-page">
      <LoginForm />
    </main>
  );
}
