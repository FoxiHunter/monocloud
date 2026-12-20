import type { OperationKind } from "../server/wallet";

const MINUTE_FORMS: Record<Intl.LDMLPluralRule, string> = {
  zero: "минут",
  one: "минута",
  two: "минуты",
  few: "минуты",
  many: "минут",
  other: "минуты",
};

const OPERATION_LABELS: Record<OperationKind, string> = {
  topup: "Пополнение",
  bonus: "Бонус",
};

const pluralRules = new Intl.PluralRules("ru-RU");

const integerFormat = new Intl.NumberFormat("ru-RU");

const dateTimeFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow",
});

export function formatRub(amountKop: number): string {
  const fractionDigits = amountKop % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amountKop / 100);
}

export function formatMinutes(
  minutes: number,
  grammaticalCase: "nominative" | "accusative" = "nominative",
): string {
  const rule = pluralRules.select(minutes);
  const form = rule === "one" && grammaticalCase === "accusative" ? "минуту" : MINUTE_FORMS[rule];
  return `${integerFormat.format(minutes)} ${form}`;
}

export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

export function operationLabel(kind: OperationKind): string {
  return OPERATION_LABELS[kind];
}
