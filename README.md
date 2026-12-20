# MonoCloud

Я развиваю MonoCloud, сервис облачного гейминга. Игрок подключает Steam, пополняет баланс и играет в браузере по тарифу 0,70 ₽ за минуту. Прототип сайта работает на Vercel: [monocloud.vercel.app](https://monocloud.vercel.app/).

В прототипе баланс и журнал операций хранятся в браузере. В этом репозитории я собираю серверную часть по архитектуре из КТ3. Каждый модуль приходит через отдельную ветку и pull request с тестами, CI и ревью.

## Стек

- TypeScript, Node.js 24.
- PostgreSQL для баланса и журнала операций.
- Vitest для модульных тестов, ESLint для проверки стиля, `tsc` для проверки типов.
- GitHub Actions для CI.

## Установка

```bash
npm install
```

## Модули

| Модуль | Файл | Что делает |
| --- | --- | --- |
| `wallet` | `src/server/wallet.ts` | Баланс игрока, журнал операций, приветственный бонус 42 ₽, число полных минут по тарифу. Интерфейс описан в [архитектуре](docs/architecture.md#wallet). |
| `db` | `src/server/db.ts` | Запросы к PostgreSQL и транзакции. Строку подключения берёт из переменной окружения `DATABASE_URL`. |

Схема таблиц `users` и `operations` лежит в `db/schema.sql`.

## Тесты

```bash
npm test
```

Для тестов не нужен установленный PostgreSQL. Vitest поднимает PGlite, это PostgreSQL, собранный в WebAssembly, и применяет к нему `db/schema.sql`. Так тесты проверяют настоящие ограничения базы: `UNIQUE` на ключ операции, `CHECK` на сумму и откат транзакции.

## Проверка стиля и типов

```bash
npm run lint
npm run typecheck
```

## Структура проекта

```
monocloud/
  README.md
  package.json             # зависимости и команды
  tsconfig.json            # настройки TypeScript
  eslint.config.js         # правила ESLint
  db/schema.sql            # таблицы users и operations
  src/server/
    db.ts                  # подключение к PostgreSQL, транзакции
    wallet.ts              # баланс, журнал, бонус, минуты
  tests/
    wallet.test.ts         # модульные тесты wallet (Vitest)
    helpers/testDb.ts      # тестовая база PGlite
  docs/                    # бэклог, доска, спринт, требования, архитектура
  .github/workflows/ci.yml # CI: ESLint + tsc + Vitest
```

## Документация

- [Бэклог продукта](docs/backlog.md)
- [Доска и правило «Готово»](docs/board.md)
- [Спринт 1](docs/sprint-1.md)
- [Требования (user stories)](docs/requirements.md)
- [Архитектура и интерфейсы модулей](docs/architecture.md)
- [Настройка Git и рабочий процесс](docs/git-setup.md)
- [Отчёт по КТ4: модуль wallet, тесты, CI и ревью](docs/kt4.md)
