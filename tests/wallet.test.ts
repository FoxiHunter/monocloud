import { describe, expect, it } from "vitest";

import { minutesLeft } from "../src/server/wallet";

describe("minutesLeft", () => {
  it("100 ₽ по тарифу 0,70 ₽/мин хватает на 142 полные минуты", () => {
    expect(minutesLeft(10_000)).toBe(142);
  });

  it("приветственных 42 ₽ хватает на 60 минут", () => {
    expect(minutesLeft(4_200)).toBe(60);
  });

  it("округляет вниз на границе минуты", () => {
    expect(minutesLeft(0)).toBe(0);
    expect(minutesLeft(69)).toBe(0);
    expect(minutesLeft(70)).toBe(1);
    expect(minutesLeft(139)).toBe(1);
  });

  it("считает по переданному тарифу", () => {
    expect(minutesLeft(10_000, 50)).toBe(200);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "отклоняет некорректный баланс %s",
    (balanceKop) => {
      expect(() => minutesLeft(balanceKop)).toThrow(RangeError);
    },
  );

  it.each([0, -70, 0.5, Number.NaN])("отклоняет некорректный тариф %s", (rate) => {
    expect(() => minutesLeft(10_000, rate)).toThrow(RangeError);
  });
});
