export const DEFAULT_RATE_KOP_PER_MIN = 70;

export function minutesLeft(
  balanceKop: number,
  rateKopPerMin: number = DEFAULT_RATE_KOP_PER_MIN,
): number {
  if (!Number.isSafeInteger(balanceKop) || balanceKop < 0) {
    throw new RangeError(`Баланс должен быть целым неотрицательным числом копеек: ${balanceKop}`);
  }
  if (!Number.isSafeInteger(rateKopPerMin) || rateKopPerMin <= 0) {
    throw new RangeError(`Тариф должен быть целым положительным числом копеек: ${rateKopPerMin}`);
  }
  return Math.floor(balanceKop / rateKopPerMin);
}
