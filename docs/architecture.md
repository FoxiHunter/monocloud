# Архитектура MonoCloud

## Контекст и выбор сервера

Судя по сборке сайта, кабинет хранит аккаунты, баланс, журнал операций и тестовые игры в `localStorage` через Zustand, под ключом `monocloud-store`. В этой версии вход и расчёт хэша пароля происходят на клиенте. Регистрация показывает стартовые 42 ₽. Я использую эту сборку как описание прототипа и проектирую подключение оплаты на сервере. [Сайт MonoCloud](https://monocloud.vercel.app/)

Если игрок изменит число в хранилище браузера, он сможет нарисовать себе любой баланс. Для US-2 нельзя принимать это число как сумму на счёте. Поэтому я храню баланс и операции в PostgreSQL. Браузер показывает то, что прочитал с сервера. Зачисление проводится после проверки платежа у ЮKassa.

Я оставляю сайт на Vercel и выбираю TypeScript. Страницы кабинета и библиотеки остаются в Next.js, а HTTP-методы `/api/*` обрабатывают Route Handlers того же приложения. Доступ к PostgreSQL идёт через серверный модуль `db`. Провайдера базы выберу перед реализацией. [Документация Next.js по Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)

## Схема связей

Стрелка идёт от вызывающего модуля к тому, который он использует. Пунктир показывает будущий вызов из `sessions`. Входящие HTTP-запросы, в том числе уведомления ЮKassa, принимают обработчики Next.js.

```mermaid
flowchart TB
    web["Next.js<br/>Страницы и Route Handlers<br/>/dashboard · /library · /auth/login · /api/*"]:::entry
    auth["auth<br/>Проверка входа"]:::module
    wallet["wallet<br/>Баланс и журнал"]:::module
    payments["payments<br/>Пополнение"]:::module
    library["library<br/>Библиотека игр"]:::module
    steam["steam<br/>Привязка аккаунта"]:::module
    sessions["sessions<br/>вне КТ3"]:::future
    paymentAdapter["Адаптер ЮKassa"]:::adapter
    yookassa["ЮKassa API"]:::external
    steamApi["Steam Web API"]:::external
    steamOpenId["Steam OpenID"]:::external
    db["db<br/>Доступ к PostgreSQL"]:::db
    postgres[("PostgreSQL")]:::storage
    web --> auth
    web --> wallet
    web --> payments
    web --> library
    web --> steam
    auth --> db
    wallet --> db
    payments --> wallet
    payments --> db
    payments --> paymentAdapter
    paymentAdapter --> yookassa
    library --> steam
    library --> steamApi
    steam --> db
    steam --> steamOpenId
    steam --> steamApi
    sessions -.-> wallet
    db --> postgres
    classDef entry fill:#e7efff,stroke:#7497d0,color:#162741
    classDef module fill:#ffffff,stroke:#9eafd0,color:#162741
    classDef future fill:#f8fafc,stroke:#6a788e,color:#162741,stroke-dasharray:5 4
    classDef adapter fill:#f0f4ff,stroke:#a3b2d4,color:#162741
    classDef external fill:#fff3e6,stroke:#ca9b62,color:#162741
    classDef db fill:#e5f2ee,stroke:#85afa3,color:#162741
    classDef storage fill:#e5f2ee,stroke:#85afa3,color:#162741
```

![Схема вызовов модулей MonoCloud](architecture.png)

В текстовой схеме `-->` обозначает вызов, `- - >` обозначает будущую связь.

```text
Next.js (/dashboard, /library, /auth/login, /api/*) --> auth, wallet, payments, library, steam
auth --> db
wallet --> db
payments --> wallet, db, YooKassa adapter
YooKassa adapter --> YooKassa API
library --> steam, Steam Web API
steam --> db, Steam OpenID, Steam Web API
sessions (outside KT3) - - > wallet
db --> PostgreSQL
```

## Модули и принципы

| Модуль | За что отвечает | Что вызывает |
| --- | --- | --- |
| Next.js, страницы и обработчики | Принимает запрос, проверяет вход через `auth`, вызывает нужный модуль и показывает результат. | `auth`, `wallet`, `payments`, `steam`, `library` |
| `auth` | Проверяет сессию MonoCloud и загружает профиль пользователя. Серверная форма входа проверяет пароль и выдаёт сессию. | `db` |
| `wallet` | Хранит баланс и журнал, начисляет бонус, считает полные минуты. | `db` |
| `payments` | Создаёт платёж, сверяет уведомление с ЮKassa и просит `wallet` зачислить подтверждённую сумму. | `wallet`, `db`, адаптер ЮKassa |
| Адаптер ЮKassa | Переводит запросы `payments` в формат ЮKassa и разбирает ответы. | ЮKassa API |
| `steam` | Проверяет вход через Steam, сохраняет и удаляет привязку. Через Web API получает имя и аватар. | `db`, Steam OpenID, Steam Web API |
| `library` | По сохранённому SteamID получает список доступных игр, подставляет обложки и различает состояния библиотеки. | `steam`, Steam Web API |
| `db` | Выполняет запросы к PostgreSQL и даёт модулям открыть транзакцию. | PostgreSQL |
| `sessions` (вне КТ3) | В будущем будет вести игровой сеанс и запрашивать списание через `wallet`. | `wallet` |

- Высокая связность внутри модуля. Я собираю изменение баланса и запись операции в `wallet`. Иначе при сбое между двумя записями игрок может увидеть баланс без соответствующей строки в истории.
- Низкая связанность между модулями. `payments` передаёт в `wallet` пользователя, тип операции, сумму и строковый `key`. `wallet` использует `key` для защиты от повтора и не разбирает данные ЮKassa. Если формат уведомлений изменится, поправлю адаптер и обработку платежей.
- Сокрытие информации. Остальные модули читают баланс и журнал через функции `wallet`. Таблицы `users` и `operations` могут поменяться, пока вход и выход этих функций остаются прежними.
- Направление зависимостей. Страницы и обработчики вызывают серверные модули. `library` берёт привязку через `steam`, а `steam` может подключить аккаунт без загрузки игр. `db` предоставляет доступ к базе, бизнес-правила остаются в вызывающих модулях.

## Интерфейсы

Таблицы и объявления TypeScript описывают контракт для реализации в КТ4. `db` и адаптер ЮKassa служат внутренними деталями доступа к хранилищу и платёжному API. Все `userId` для действий игрока сервер берёт из проверенной сессии. Ошибки базы и внешних сервисов обработчик переводит в сообщение о временном сбое. Ключи ЮKassa и Steam Web API читаю из серверных переменных окружения Vercel. Секреты и технические подробности в ответ не включаю.

### auth

| Функция | Вход | Выход | Ошибки и особые случаи |
| --- | --- | --- | --- |
| `getSessionUser` | HTTP-запрос с cookie сессии. | Профиль `User` или `null`. | `null`, если сессии нет, она просрочена, подпись не проходит проверку или пользователь удалён. Сбой базы обрабатывается отдельно от отсутствия входа. |
| `requireUser` | HTTP-запрос с cookie сессии. | Профиль `User`. | `UnauthorizedError`, если `getSessionUser` вернул `null`. Страница отправляет на `/auth/login`, API отвечает `401`. |

```ts
type User = {
  id: string;
  email: string;
  handle: string;
  displayName: string;
};

declare function getSessionUser(req: Request): Promise<User | null>;
declare function requireUser(req: Request): Promise<User>;
```

После проверки email и пароля серверная форма входа выдаёт подписанную cookie с идентификатором пользователя и сроком действия. Я ставлю `HttpOnly`, `Secure` и `SameSite=Lax`, чтобы cookie не читалась из JavaScript, шла по HTTPS и сохранялась при возврате из Steam и ЮKassa. Страницы проверяют ту же сессию, что и API. Для данных кабинета отключаю совместное кэширование между пользователями.

### wallet

| Функция | Вход | Выход | Ошибки и особые случаи |
| --- | --- | --- | --- |
| `getBalance` | `userId`. | Баланс в целых копейках. | Ошибка, если пользователя в базе нет. |
| `grantWelcomeBonus` | `userId` нового игрока. | Операция бонуса на 4 200 коп. | Повтор с ключом `welcome:{userId}` возвращает ту же операцию без начисления. |
| `applyOperation` | `userId`, тип `topup` или `bonus`, положительная целая сумма в копейках, строковый `key`, необязательная подпись `note`. | Записанная операция и признак `duplicate`. | При том же ключе и тех же реквизитах возвращает прежнюю операцию. Если по ключу уже записаны другие пользователь, тип или сумма, сообщает о конфликте. Некорректную сумму отклоняет. |
| `listOperations` | `userId`, необязательные лимит и курсор. | Массив операций, новые сверху. Пустой журнал даёт `[]`. | Некорректный лимит или курсор отклоняется. Записи с одинаковым временем сортируются по `id`, чтобы порядок оставался стабильным. |
| `minutesLeft` | Неотрицательный баланс в целых копейках и положительный тариф в копейках за минуту. Тариф по умолчанию 70 коп./мин. | Число полных минут, округлённое вниз. | `RangeError` при отрицательном или нецелом балансе, нулевом, отрицательном или нецелом тарифе. Базу функция не читает. |

```ts
type Operation = {
  id: string;
  userId: string;
  kind: "topup" | "bonus";
  amountKop: number;
  note?: string;
  createdAt: string;
};

declare function getBalance(userId: string): Promise<number>;
declare function grantWelcomeBonus(userId: string): Promise<Operation>;
declare function applyOperation(op: {
  userId: string;
  kind: "topup" | "bonus";
  amountKop: number;
  key: string;
  note?: string;
}): Promise<{ operation: Operation; duplicate: boolean }>;
declare function listOperations(
  userId: string,
  opts?: { limit?: number; cursor?: string }
): Promise<Operation[]>;
declare function minutesLeft(balanceKop: number, rateKopPerMin?: number): number;
```

При первом открытии кабинета новый игрок получает бонус через `grantWelcomeBonus`. Функция вызывает `applyOperation` с одним и тем же ключом. Два одновременных запроса дают одну запись по ограничению `UNIQUE`. В той же транзакции `wallet` прибавляет сумму к текущему балансу в базе. Порядок записей журнала задаю по `created_at DESC, id DESC`. Например, для 10 000 коп. функция `minutesLeft` возвращает 142.

### payments

| Функция | Вход | Выход | Ошибки и особые случаи |
| --- | --- | --- | --- |
| `createTopup` | `userId` из сессии, сумма в рублях. | `paymentId` ЮKassa и `confirmationUrl` формы оплаты. | `InvalidAmountError`, если сумма вне 100-15 000 ₽ включительно, неконечная или содержит доли копейки. При сбое ЮKassa возвращает временную ошибку. |
| `handlePaymentNotification` | Тело уведомления неизвестного формата. | `credited` при зачислении, `duplicate` при повторе, `ignored` для остальных событий, включая подтверждённую отмену. | При сбое запроса или базы обработчик отвечает временной ошибкой и принимает повтор. Некорректные или неподтверждённые события не меняют баланс. |
| `getTopupStatus` | `userId` из сессии, `paymentId` открытой оплаты. | `pending`, `credited`, `canceled` или `null`. | `null`, если платежа нет или он принадлежит другому игроку. Отдаёт `credited` только после проведённой операции. |

```ts
declare function createTopup(
  userId: string,
  amountRub: number
): Promise<{ paymentId: string; confirmationUrl: string }>;
declare function handlePaymentNotification(
  body: unknown
): Promise<"credited" | "duplicate" | "ignored">;
declare function getTopupStatus(
  userId: string,
  paymentId: string
): Promise<"pending" | "credited" | "canceled" | null>;
```

1. `createTopup` проверяет сумму и переводит её в целые копейки. Адаптер передаёт ЮKassa сумму в рублях строкой с двумя знаками после точки. Для повтора одного и того же POST-запроса к ЮKassa сохраняю его `Idempotence-Key`. Перед выдачей ссылки сохраняю `paymentId`, владельца и сумму в базе. Оплату открываю в отдельной вкладке или окне, где есть форма ЮKassa. [Процесс платежа](https://yookassa.ru/developers/payment-acceptance/getting-started/payment-process), [Формат взаимодействия](https://yookassa.ru/developers/using-api/interaction-format)
2. Подписываюсь на `payment.succeeded` и `payment.canceled`. `handlePaymentNotification` берёт идентификатор из уведомления, запрашивает сам платёж у ЮKassa и сверяет его с локальной записью. Для начисления нужны статус `succeeded`, та же сумма и валюта `RUB`. Владельца берёт из базы. При подтверждённом `canceled` сохраняет отказ без записи в журнале. Документация разрешает проверять уведомление по статусу объекта или IP отправителя. Я выбрал проверку статуса. [Входящие уведомления ЮKassa](https://yookassa.ru/developers/using-api/webhooks)
3. Для начисления `payments` вызывает `applyOperation` с ключом `topup:{paymentId}`. После фиксации операции ставит `credited` в записи платежа. Если запись статуса оборвалась, повтор увидит прежнюю операцию и завершит обновление статуса. На обработанное уведомление, включая повтор, сервер возвращает HTTP 200. При временном сбое возвращает HTTP 503, чтобы ЮKassa повторила доставку. [Входящие уведомления ЮKassa](https://yookassa.ru/developers/using-api/webhooks)
4. Открытый кабинет обновляет серверную часть `/dashboard` с `paymentId` через `router.refresh()`, пока платёж ожидает подтверждения. Страница читает статус через `getTopupStatus` и только после `credited` показывает перечитанный баланс и журнал. Для `canceled` выводит ошибку. Если вкладку закрыли и статус ещё `pending`, кабинет сообщает, что подтверждения пока нет. Такое сообщение не запрещает фоновому уведомлению завершить уже оплаченный платёж. [Документация Next.js по useRouter](https://nextjs.org/docs/app/api-reference/functions/use-router)

### steam

| Функция | Вход | Выход | Ошибки и особые случаи |
| --- | --- | --- | --- |
| `getLoginUrl` | `returnUrl`, фиксированный HTTPS-адрес callback MonoCloud с одноразовой меткой привязки. | URL официального входа Steam OpenID. | Отклоняет адрес вне настроенного домена и пути callback. |
| `completeLink` | `userId` из сессии, параметры `query` из callback. | Проверенный `SteamProfile`. | `InvalidSteamResponseError`, если Steam отказал, подпись не прошла проверку или callback не совпал с началом привязки. Сбой Steam Web API возвращает временную ошибку. |
| `unlink` | `userId` из сессии. | `void` после удаления привязки. | Если привязка уже удалена, повтор завершается успешно. |
| `getLinkedProfile` | `userId`. | Сохранённый `SteamProfile` или `null`. | `null` при отсутствии привязки. Сбой базы обрабатывается отдельно. |

```ts
type SteamProfile = {
  steamId: string;
  personaName: string;
  avatarUrl: string;
};

declare function getLoginUrl(returnUrl: string): string;
declare function completeLink(
  userId: string,
  query: Record<string, string>
): Promise<SteamProfile>;
declare function unlink(userId: string): Promise<void>;
declare function getLinkedProfile(userId: string): Promise<SteamProfile | null>;
```

Игрок вводит пароль на странице Steam. MonoCloud связывает callback с той же серверной сессией через одноразовую метку. Для проверки подписи сервер отправляет исходные поля `openid.*` на `https://steamcommunity.com/openid/login`, меняет только `openid.mode` на `check_authentication` и ждёт `is_valid:true`. Проверяет адрес возврата и свежесть ответа. [OpenID Authentication 2.0, проверка утверждений](https://openid.net/specs/openid-authentication-2_0.html#verification)

Из подтверждённого `openid.claimed_id` извлекаю SteamID после проверки по шаблону `^https://steamcommunity\.com/openid/id/[0-9]{17}$`. Valve в документации приводит идентификатор с `http://`. Для такого ответа после проверки исходной подписи привожу протокол идентификатора к `https://` только для проверки шаблона. Сам идентификатор по сети не открываю. Для имени и аватара запрашиваю `GetPlayerSummaries` по проверенному SteamID и сохраняю результат. [Steam OpenID](https://partner.steamgames.com/doc/features/auth), [ISteamUser](https://partner.steamgames.com/doc/webapi/ISteamUser)

### library

| Функция | Вход | Выход | Ошибки и особые случаи |
| --- | --- | --- | --- |
| `getLibrary` | `userId` из сессии. | Массив `Game[]`. Подтверждённая пустая библиотека даёт `[]`. | `SteamNotLinkedError` без привязки, `PrivateProfileError` при недоступных настройках видимости, `SteamUnavailableError` при сетевом сбое, таймауте или ошибке Steam. |

```ts
type Game = {
  appId: number;
  title: string;
  coverUrl: string | null;
};

declare function getLibrary(userId: string): Promise<Game[]>;
```

`getLibrary` получает SteamID через `getLinkedProfile`, затем сервер запрашивает `GetOwnedGames` с ключом Steam Web API и `include_appinfo=true`. Этот параметр даёт название и данные иконки. Для обложки беру доступный ресурс магазина Steam по `appId`. Если его нет, карточка показывает заглушку. [IPlayerService](https://partner.steamgames.com/doc/webapi/IPlayerService#GetOwnedGames), [Графические материалы Steam](https://partner.steamgames.com/doc/store/assets)

Закрытая библиотека может дать ответ с пустым объектом `response` без списка. Я сверяю `communityvisibilitystate` из `GetPlayerSummaries`: 3 означает публичный профиль, 1 или 2 означает, что профиль не открыт всем. Публичный профиль всё равно может скрывать сведения об играх. Явный ноль в `game_count` или явный пустой список у открытого профиля считаю пустой библиотекой. Если у публичного профиля вернулся пустой объект без счётчика и списка, показываю подсказку «Steam не вернул список игр. Проверьте доступ к сведениям об играх». Для закрытого профиля прошу открыть профиль и сведения об играх в настройках приватности Steam. [ISteamUser](https://partner.steamgames.com/doc/webapi/ISteamUser), [Настройки приватности Steam](https://help.steampowered.com/faqs/view/588C-C67D-0251-C276)

### Маршруты

| Маршрут | Назначение и результат |
| --- | --- |
| `GET /dashboard` | Проверяет сессию, показывает профиль, баланс и журнал, а также текущую привязку Steam. Для открытого платежа читает статус по `paymentId`. Без сессии отправляет на `/auth/login`. |
| `GET /auth/login` | Показывает форму входа. Если сессия уже есть, отправляет на `/dashboard`. Успешная отправка формы создаёт cookie на сервере и тоже ведёт в кабинет. |
| `GET /library` | Страница библиотеки с проверкой сессии. Загружает список через `GET /api/library` и по кнопке повторяет запрос. |
| `POST /api/payments/topup` | Проверяет сессию и принимает `amountRub`. Возвращает идентификатор и ссылку, при ошибке суммы отвечает `400`. |
| `POST /api/payments/notify` | Принимает уведомление ЮKassa. Пользовательская сессия здесь не нужна. Проверяет платёж запросом к ЮKassa. |
| `GET /api/steam/login` | Проверяет сессию, начинает привязку и перенаправляет на Steam. |
| `GET /api/steam/callback` | Проверяет сессию, одноразовую метку и ответ Steam. Сохраняет привязку и возвращает в кабинет. При отказе игрок видит сообщение, прежняя привязка сохраняется. |
| `DELETE /api/steam` | Проверяет сессию и удаляет привязку текущего игрока. После успеха отвечает `204`. |
| `GET /api/library` | Проверяет сессию и возвращает `Game[]`. Для отсутствующей привязки отвечает `409`, для закрытого профиля `403`, при недоступном Steam `503`. |

## Данные

| Таблица | Поля и ограничения |
| --- | --- |
| `users` | `id` PK, `email` UNIQUE, `handle`, `display_name`, `password_hash`, `balance_kop` DEFAULT 0 CHECK (balance_kop >= 0), `created_at`. |
| `operations` | `id` PK, `user_id` FK на `users.id`, `kind` со значениями `topup` и `bonus`, `amount_kop` CHECK (amount_kop > 0), `key` UNIQUE, `note`, `created_at`. |
| `payments` | `id` PK и идентификатор ЮKassa, `user_id` FK на `users.id`, `amount_kop`, `status` со значениями `pending`, `credited` и `canceled`, `created_at`. |
| `steam_links` | `user_id` UNIQUE и FK на `users.id`, `steam_id` строкой, `persona_name`, `avatar_url`, `linked_at`. Строка сохраняет все цифры SteamID. |

Суммы в базе целочисленные. Все обязательные поля защищаю `NOT NULL`. Например, платёж в 100 ₽ даёт запись `topup` на 10 000 коп. и прибавляет 10 000 коп. к `users.balance_kop` в той же транзакции. Другие модули узнают результат через интерфейс `wallet`. Структура таблиц учёта им для этого не нужна.

## Трассируемость

Номер рядом с требованием соответствует критерию готовности в [требованиях](requirements.md#истории-и-критерии-готовности).

| US | Требование | Модуль | Функция | Маршрут |
| --- | --- | --- | --- | --- |
| US-1 | 1.1. Проверить сессию при открытии формы входа | `auth` | `getSessionUser` | `GET /auth/login` |
| US-1 | 1.1, 1.2. Защитить кабинет и получить профиль игрока | `auth` | `requireUser` | `GET /dashboard` |
| US-1 | 1.2. Показать баланс в рублях | `wallet` | `getBalance` | `GET /dashboard` |
| US-1 | 1.3. Показать число полных минут | `wallet` | `minutesLeft` | `GET /dashboard` |
| US-1 | 1.4. Выдать 42 ₽ ровно один раз | `wallet` | `grantWelcomeBonus`, `applyOperation` | `GET /dashboard` |
| US-2 | 2.1, 2.2. Проверить сумму и открыть форму оплаты | `payments` | `createTopup` | `POST /api/payments/topup` |
| US-2 | 2.2, 2.3. Показать успех, отказ или ожидание | `payments` | `getTopupStatus` | `GET /dashboard` |
| US-2 | 2.2. Обновить баланс после подтверждения | `wallet` | `getBalance` | `GET /dashboard` |
| US-2 | 2.2, 2.3, 2.4. Проверить результат оплаты у ЮKassa | `payments` | `handlePaymentNotification` | `POST /api/payments/notify` |
| US-2 | 2.4. Зачислить платёж в баланс и журнал ровно один раз | `wallet` | `applyOperation` | `POST /api/payments/notify` |
| US-3 | 3.1, 3.2, 3.3. Вывести журнал, отдельную строку бонуса или пустое состояние | `wallet` | `listOperations` | `GET /dashboard` |
| US-4 | 4.1. Отправить игрока на официальный вход Steam | `steam` | `getLoginUrl` | `GET /api/steam/login` |
| US-4 | 4.2. Проверить ответ Steam и сохранить SteamID | `steam` | `completeLink` | `GET /api/steam/callback` |
| US-4 | 4.2, 4.3. Показать имя и аватар или состояние без привязки | `steam` | `getLinkedProfile` | `GET /dashboard` |
| US-4 | 4.3. Удалить привязку | `steam` | `unlink` | `DELETE /api/steam` |
| US-5 | 5.1, 5.2. Получить SteamID или определить, что Steam не привязан | `steam` | `getLinkedProfile` | `GET /api/library` |
| US-5 | 5.1, 5.2, 5.3, 5.4. Показать список или нужное состояние и поддержать повтор запроса | `library` | `getLibrary` | `GET /api/library` |

Я сверил таблицу в обе стороны. Все 5 историй и все 18 критериев из DoD покрыты. Все 15 функций из интерфейсов встречаются в таблице у своих модулей.

## Риски и решения

1. Вход из прототипа придётся перенести с `localStorage` на сервер. До начала КТ4 проверю, сколько займут серверная регистрация и выдача сессии через существующие формы. Локальные хэши паролей и баланс из браузера не беру за исходные данные. Если объём выходит за 3 очка, вынесу перенос входа в отдельную задачу и пересчитаю оценку US-1.
2. ЮKassa может прислать одно уведомление несколько раз или доставить его после возвращения игрока. Проверяю платёж у ЮKassa, а повторное начисление останавливаю уникальным ключом операции. Кабинет в это время показывает ожидание.
3. Ответ Steam OpenID должен соответствовать начатой привязке. Проверяю подпись, адрес возврата и одноразовую метку, связанную с сессией. Отдельно проверю вход с реальным Steam-аккаунтом и вид `claimed_id`, который Steam выдаёт на тестовом callback.
4. Steam может скрыть игры при публичном профиле, а сбой Steam не должен выглядеть как пустая библиотека. На тестовом деплое сверю ответы для открытого, пустого и закрытого аккаунтов. При сетевой ошибке покажу кнопку «Повторить».
5. Холодный запуск на Vercel или долгое соединение с PostgreSQL может сорвать лимит в 2 секунды. Баланс читаю сразу после проверки сессии, без запросов к Steam и ЮKassa. Замерю время по NFR-3, включая первый вход после простоя.

## Состояние на КТ5

Дата состояния 21 декабря 2026. Схема и интерфейсы выше остались такими, какими я описал их в КТ3.

| Модуль | Состояние | Где код |
| --- | --- | --- |
| Next.js, страницы | Готовы `/dashboard`, `/auth/login`, `/auth/register` | `src/app/` |
| `auth` | Готов | `src/server/auth.ts` |
| `wallet` | Готов | `src/server/wallet.ts` |
| `db` | Готов. С `DATABASE_URL` работает через `pg`, без него через локальный PGlite | `src/server/db.ts`, `src/server/localDb.ts` |
| `payments`, адаптер ЮKassa | Не начаты, задача 2 в [бэклоге](backlog.md) | |
| `steam`, `library` | Не начаты, задачи 4 и 5 в бэклоге | |
| `sessions` | Не начат, задача 6 в бэклоге | |

Что добавилось к интерфейсам КТ3:

- `auth` получил `registerUser`, `authenticate` и `createSession`. В КТ3 я описал только проверку сессии, а для переноса входа на сервер понадобились регистрация и выдача cookie.
- Страницы узнают игрока через `getUserBySessionToken`. У серверных компонентов Next.js нет объекта `Request`, cookie они читают функцией `cookies()`. `getSessionUser` и `requireUser` работают с той же проверкой и нужны будущим обработчикам `/api/*`.
- `history` отдаёт журнал порциями по 10 операций поверх `listOperations`.
- На localhost cookie сессии ставится без `Secure`, потому что локальный сервер работает по HTTP. На остальных адресах `Secure` включён.

Таблиц `payments` и `steam_links` в `db/schema.sql` пока нет, они появятся вместе со своими модулями.
