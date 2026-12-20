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

## Тесты

```bash
npm test
```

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
  docs/                    # бэклог, доска, спринт, требования, архитектура
```

## Документация

- [Бэклог продукта](docs/backlog.md)
- [Доска и правило «Готово»](docs/board.md)
- [Спринт 1](docs/sprint-1.md)
- [Требования (user stories)](docs/requirements.md)
- [Архитектура и интерфейсы модулей](docs/architecture.md)
- [Настройка Git и рабочий процесс](docs/git-setup.md)
