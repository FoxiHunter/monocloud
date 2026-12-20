import Link from "next/link";
import { redirect } from "next/navigation";

import {
  formatDateTime,
  formatMinutes,
  formatRub,
  operationLabel,
} from "../../lib/format";
import {
  DEFAULT_RATE_KOP_PER_MIN,
  getBalance,
  grantWelcomeBonus,
  listOperations,
  minutesLeft,
  type Operation,
} from "../../server/wallet";
import { currentUser } from "../session";
import { SiteHeader } from "../SiteHeader";

const PAGE_SIZE = 10;

type DashboardProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

async function loadHistory(
  userId: string,
  cursor: string | undefined,
): Promise<{ operations: Operation[]; hasMore: boolean }> {
  try {
    const page = await listOperations(userId, { limit: PAGE_SIZE + 1, cursor });
    return { operations: page.slice(0, PAGE_SIZE), hasMore: page.length > PAGE_SIZE };
  } catch (error) {
    if (error instanceof RangeError) {
      redirect("/dashboard");
    }
    throw error;
  }
}

export default async function DashboardPage({ searchParams }: DashboardProps) {
  const user = await currentUser();
  if (user === null) {
    redirect("/auth/login");
  }

  const { cursor } = await searchParams;
  const pageCursor = typeof cursor === "string" ? cursor : undefined;

  await grantWelcomeBonus(user.id);
  const balance = await getBalance(user.id);
  const { operations, hasMore } = await loadHistory(user.id, pageCursor);
  const lastId = operations.at(-1)?.id;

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
            Хватит на {formatMinutes(minutesLeft(balance))} игры по тарифу{" "}
            {formatRub(DEFAULT_RATE_KOP_PER_MIN)}/мин
          </p>
        </section>

        <section className="card">
          <h2>История операций</h2>
          {operations.length === 0 ? (
            <p className="hint">Операций пока нет</p>
          ) : (
            <table className="history">
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Тип</th>
                  <th>Сумма</th>
                  <th>Пометка</th>
                </tr>
              </thead>
              <tbody>
                {operations.map((op) => (
                  <tr key={op.id}>
                    <td>{formatDateTime(op.createdAt)}</td>
                    <td>{operationLabel(op.kind)}</td>
                    <td className="amount">+{formatRub(op.amountKop)}</td>
                    <td>{op.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="pager">
            {pageCursor !== undefined && <Link href="/dashboard">К последним операциям</Link>}
            {hasMore && lastId !== undefined && (
              <Link href={`/dashboard?cursor=${lastId}`}>Более ранние операции</Link>
            )}
          </p>
        </section>
      </main>
    </>
  );
}
