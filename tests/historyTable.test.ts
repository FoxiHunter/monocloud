import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HistoryTable } from "../src/app/dashboard/HistoryTable";
import type { Operation } from "../src/server/wallet";

const bonus: Operation = {
  id: "1",
  userId: "player",
  kind: "bonus",
  amountKop: 4_200,
  note: "60 минут",
  createdAt: "2026-12-20T10:43:00.000Z",
};

const topup: Operation = {
  id: "2",
  userId: "player",
  kind: "topup",
  amountKop: 10_000,
  createdAt: "2026-12-20T11:00:00.000Z",
};

function render(operations: Operation[], isFirstPage = true): string {
  return renderToStaticMarkup(createElement(HistoryTable, { operations, isFirstPage }));
}

function rows(html: string): string[][] {
  const body = html.split("<tbody>")[1] ?? "";
  return body
    .split("</tr>")
    .slice(0, -1)
    .map((row) =>
      [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((cell) =>
        (cell[1] ?? "").replace(/\s/g, " "),
      ),
    );
}

describe("HistoryTable", () => {
  it("для пустого журнала пишет «Операций пока нет» и не рисует таблицу", () => {
    const html = render([]);

    expect(html).toContain("Операций пока нет");
    expect(html).not.toContain("<table");
  });

  it("за концом журнала пишет, что более ранних операций нет", () => {
    const html = render([], false);

    expect(html).toContain("Более ранних операций нет");
    expect(html).not.toContain("Операций пока нет");
  });

  it("показывает бонус отдельной строкой с датой, типом, суммой и пометкой", () => {
    expect(rows(render([bonus]))).toEqual([["20.12.2026, 13:43", "Бонус", "+42 ₽", "60 минут"]]);
  });

  it("сохраняет порядок операций и оставляет пустой пометку пополнения", () => {
    expect(rows(render([topup, bonus]))).toEqual([
      ["20.12.2026, 14:00", "Пополнение", "+100 ₽", ""],
      ["20.12.2026, 13:43", "Бонус", "+42 ₽", "60 минут"],
    ]);
  });
});
