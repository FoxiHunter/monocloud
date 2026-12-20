import { describe, expect, it } from "vitest";

import { formatDateTime, formatMinutes, formatRub, operationLabel } from "../src/lib/format";

const NBSP = " ";

describe("formatRub", () => {
  it("показывает целые рубли без копеек", () => {
    expect(formatRub(4_200)).toBe(`42${NBSP}₽`);
    expect(formatRub(0)).toBe(`0${NBSP}₽`);
  });

  it("показывает копейки, если они есть", () => {
    expect(formatRub(70)).toBe(`0,70${NBSP}₽`);
    expect(formatRub(10_050)).toBe(`100,50${NBSP}₽`);
  });

  it("разбивает тысячи пробелом", () => {
    expect(formatRub(1_500_000)).toBe(`15${NBSP}000${NBSP}₽`);
  });
});

describe("formatMinutes", () => {
  it.each([
    [0, "0 минут"],
    [1, "1 минута"],
    [2, "2 минуты"],
    [4, "4 минуты"],
    [5, "5 минут"],
    [11, "11 минут"],
    [21, "21 минута"],
    [60, "60 минут"],
    [111, "111 минут"],
    [142, "142 минуты"],
  ])("%i → %s", (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });

  it("в винительном падеже меняет только форму единственного числа", () => {
    expect(formatMinutes(1, "accusative")).toBe("1 минуту");
    expect(formatMinutes(21, "accusative")).toBe("21 минуту");
    expect(formatMinutes(11, "accusative")).toBe("11 минут");
    expect(formatMinutes(142, "accusative")).toBe("142 минуты");
  });

  it("разбивает тысячи пробелом", () => {
    expect(formatMinutes(11_202)).toBe(`11${NBSP}202 минуты`);
  });
});

describe("formatDateTime", () => {
  it("показывает дату и время по Москве", () => {
    expect(formatDateTime("2026-12-20T10:15:00.000Z")).toBe("20.12.2026, 13:15");
  });

  it("переносит дату, если по Москве уже следующий день", () => {
    expect(formatDateTime("2026-12-31T22:30:00.000Z")).toBe("01.01.2027, 01:30");
  });
});

describe("operationLabel", () => {
  it("подписывает типы операций так, как требует US-3", () => {
    expect(operationLabel("topup")).toBe("Пополнение");
    expect(operationLabel("bonus")).toBe("Бонус");
  });
});
