import { redirect } from "next/navigation";

import { currentUser } from "../session";
import { SiteHeader } from "../SiteHeader";

export default async function DashboardPage() {
  const user = await currentUser();
  if (user === null) {
    redirect("/auth/login");
  }

  return (
    <>
      <SiteHeader user={user} />
      <main className="page">
        <section className="card">
          <h1>Профиль</h1>
          <dl className="profile">
            <dt>Никнейм</dt>
            <dd>{user.handle}</dd>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </dl>
        </section>
      </main>
    </>
  );
}
