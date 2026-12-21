import Link from "next/link";
import { redirect } from "next/navigation";

import { formatMinutes, formatRub } from "../../lib/format";
import { loadHistoryPage } from "../../server/history";
import {
  DEFAULT_RATE_KOP_PER_MIN,
  getBalance,
  grantWelcomeBonus,
  listOperations,
  minutesLeft,
} from "../../server/wallet";
import { currentUser } from "../session";
import { SiteHeader } from "../SiteHeader";
import { HistoryTable } from "./HistoryTable";

type DashboardProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function DashboardPage({ searchParams }: DashboardProps) {
  const user = await currentUser();
  if (user === null) {
    redirect("/auth/login");
  }

  const { cursor } = await searchParams;
  const pageCursor = typeof cursor === "string" ? cursor : undefined;

  await grantWelcomeBonus(user.id);
  const balance = await getBalance(user.id);
  const history = await loadHistoryPage(listOperations, user.id, pageCursor);
  if (history === null) {
    redirect("/dashboard");
  }
  const { operations, nextCursor } = history;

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

        <section className="card">
          <h2>Баланс</h2>
          <p className="balance">{formatRub(balance)}</p>
          <p className="hint">
            Хватит на {formatMinutes(minutesLeft(balance), "accusative")} игры по тарифу{" "}
            {formatRub(DEFAULT_RATE_KOP_PER_MIN)}/мин
          </p>
        </section>

        <section className="card">
          <h2>История операций</h2>
          <HistoryTable operations={operations} isFirstPage={pageCursor === undefined} />
          <p className="pager">
            {pageCursor !== undefined && <Link href="/dashboard">К последним операциям</Link>}
            {nextCursor !== null && (
              <Link href={`/dashboard?cursor=${nextCursor}`}>Более ранние операции</Link>
            )}
          </p>
        </section>
      </main>
    </>
  );
}
