import { redirect } from "next/navigation";

import { currentUser } from "../../session";
import { RegisterForm } from "./RegisterForm";

export default async function RegisterPage() {
  if (await currentUser()) {
    redirect("/dashboard");
  }

  return (
    <main className="auth-page">
      <RegisterForm />
    </main>
  );
}
