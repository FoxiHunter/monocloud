# MonoCloud

Я развиваю MonoCloud, сервис облачного гейминга. Игрок подключает Steam, пополняет баланс и играет в браузере по тарифу 0,70 ₽ за минуту. Прототип сайта работает на Vercel: [monocloud.vercel.app](https://monocloud.vercel.app/).

В прототипе вход, баланс и журнал операций хранятся в браузере. В этом репозитории я собираю серверную часть и личный кабинет по архитектуре из КТ3. Каждая задача приходит через отдельную ветку и pull request с тестами, CI и ревью.

## Стек

- Next.js 16 (App Router) и React 19, TypeScript, Node.js 24.
- PostgreSQL для пользователей, баланса и журнала операций. Локально вместо сервера PostgreSQL работает PGlite.
- Vitest для модульных тестов, ESLint для проверки стиля, `tsc` для проверки типов.
- GitHub Actions для CI.

## Запуск

Нужен Node.js 24 или новее. Устанавливать PostgreSQL не нужно.

```bash
npm install
npm run dev
```

![Кабинет MonoCloud](docs/screenshots/dashboard.jpg)

После запуска откройте [http://localhost:3000](http://localhost:3000). Без входа сайт отправит на страницу входа. Нажмите «Зарегистрироваться», введите email, никнейм и пароль не короче 8 символов, и откроется кабинет. В нём видны профиль, баланс, число минут игры и история операций. Новому игроку начисляется бонус 42 ₽, его хватает на 60 минут.

Если переменная `DATABASE_URL` не задана, сервер создаёт локальную базу PGlite в папке `.data/` и сам применяет к ней `db/schema.sql`. Там же лежит секрет для подписи cookie сессии. Чтобы начать с чистой базы, остановите сервер и удалите папку `.data/`.

Проверить продакшен-сборку можно так:

```bash
npm run build
npm start
```

## Переменные окружения

Локально переменные не нужны. На Vercel без них сервер не запустится.

| Переменная | Зачем |
| --- | --- |
| `DATABASE_URL` | Строка подключения к PostgreSQL. Схему из `db/schema.sql` нужно один раз применить к базе. |
| `SESSION_SECRET` | Ключ подписи cookie сессии, не короче 32 символов. |

## Модули

| Модуль | Файл | Что делает |
| --- | --- | --- |
| `auth` | `src/server/auth.ts` | Регистрация, вход, хэширование пароля, подписанная cookie сессии. Интерфейс описан в [архитектуре](docs/architecture.md#auth). |
| `wallet` | `src/server/wallet.ts` | Баланс игрока, журнал операций, приветственный бонус 42 ₽, число полных минут по тарифу. Интерфейс описан в [архитектуре](docs/architecture.md#wallet). |
| `history` | `src/server/history.ts` | Делит журнал на порции по 10 операций для страницы кабинета. |
| `db` | `src/server/db.ts`, `src/server/localDb.ts` | Запросы к PostgreSQL и транзакции. С `DATABASE_URL` работает через `pg`, без него через локальный PGlite. |

## Тесты

```bash
npm test
```

Для тестов не нужен установленный PostgreSQL. Vitest поднимает PGlite, это PostgreSQL, собранный в WebAssembly, и применяет к нему `db/schema.sql`. Так тесты проверяют настоящие ограничения базы: `UNIQUE` на email и ключ операции, `CHECK` на сумму и откат транзакции.

## Проверка стиля, типов и сборки

```bash
npm run lint
npm run typecheck
npm run build
```

## Структура проекта

```
monocloud/
  README.md
  package.json             # зависимости и команды
  next.config.ts           # настройки Next.js
  tsconfig.json            # настройки TypeScript
  eslint.config.js         # правила ESLint
  db/schema.sql            # таблицы users и operations
  src/
    app/                   # страницы Next.js: вход, регистрация, кабинет
    lib/                   # общие правила и форматирование
    server/
      auth.ts              # регистрация, вход, сессия
      wallet.ts            # баланс, журнал, бонус, минуты
      history.ts           # порции истории операций для кабинета
      db.ts                # подключение к PostgreSQL, транзакции
      localDb.ts           # локальная база PGlite
  tests/                   # модульные тесты (Vitest)
  docs/                    # бэклог, доска, спринты, требования, архитектура, отчёты
  .github/workflows/ci.yml # CI: ESLint + tsc + Vitest + next build
```

## Документация

- [Итоговый отчёт по КТ5](docs/kt5.md)
- [Модель процесса](docs/process.md) и [работа КТ1 о выборе модели](docs/kt1-vybor-modeli.pdf)
- [Бэклог продукта](docs/backlog.md)
- [Доска и правило «Готово»](docs/board.md)
- [Спринт 1](docs/sprint-1.md) и [спринт 2](docs/sprint-2.md)
- [Ретроспектива](docs/retro.md)
- [Требования (user stories)](docs/requirements.md)
- [Архитектура и интерфейсы модулей](docs/architecture.md)
- [Настройка Git и рабочий процесс](docs/git-setup.md)
- [Отчёт по КТ4: модуль wallet, тесты, CI и ревью](docs/kt4.md)
