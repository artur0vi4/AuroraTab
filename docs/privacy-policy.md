# Политика конфиденциальности Aurora Tab

Дата вступления в силу: 19 декабря 2026 г.

## Кратко

Aurora Tab — это расширение для Chrome, заменяющее новую вкладку на доску с группами закладок.
Расширение **не собирает, не продаёт и не передаёт** ваши персональные данные, не использует аналитику,
рекламу, трекеры и не требует создания аккаунта. У расширения нет собственного сервера.

## Какие данные хранятся

- **Группы, закладки и настройки оформления** сохраняются средствами Chrome в `chrome.storage.sync`.
  Эти данные находятся под управлением вашего Google-аккаунта и синхронизируются между вашими устройствами
  в соответствии с политикой Chrome Sync. Разработчик расширения к ним доступа не имеет.
- **Кэш иконок** (выбранные URL иконок и локальные значки) хранится только на вашем устройстве в IndexedDB браузера.
- **Экспортированные файлы** JSON сохраняются только туда, куда вы их самостоятельно сохраните.

## Сетевые запросы

Расширение не отправляет на сервер разработчика и не собирает ваши закладки, заголовки или историю.

Для отображения иконок закладок расширение:
1. Для закладок, у которых ещё нет сохранённой иконки, браузер запрашивает картинку по домену сайта у сервисов
   Google s2 favicons (`https://www.google.com/s2/favicons`), Bitwarden Icons (`https://icons.bitwarden.net/...`),
   Яндекс.Иконки (`https://favicon.yandex.net/favicon/v2/...`) и напрямую у самого сайта закладки по стандартным путям
   (`/apple-touch-icon.png`, `/favicon.ico`). Из найденных значков выбирается самый крупный; выбранный адрес иконки
   запоминается локально, чтобы не запрашивать её повторно. Эти сервисы получают домен сайта (и стандартные для
   HTTP-запроса данные, такие как IP-адрес).
2. Если все сетевые варианты недоступны или не дали иконку, расширение пытается взять иконку из локального кэша
   иконок Chrome (`_favicon`) — без обращения к сети.
3. Если получить иконку не удалось, рисуется локальная монограмма — без сетевых запросов.
4. Если вы сами указали ссылку на иконку закладки, браузер загружает изображение напрямую с этого адреса.
5. Сервис DuckDuckGo icons не используется.

Расширение не читает и не передаёт содержимое страниц, историю просмотров, пароли или файлы.

## Разрешения

- `storage` — хранение групп, закладок и настроек в `chrome.storage.sync`.
- `favicon` — доступ к локальному кэшу иконок Chrome для отображения значков закладок.
- `chrome_url_overrides.newtab` — показ доски закладок на новой вкладке.

## Дети

Расширение не предназначено для целенаправленного сбора данных у кого-либо, включая детей.

## Изменения

При изменении политики обновлённая версия будет опубликована по этому же адресу с новой датой вступления в силу.

## Контакты

По вопросам конфиденциальности: [GitHub Issues](https://github.com/artur0vi4/AuroraTab/issues) или Telegram [@jamurai](https://t.me/jamurai).

---

# Aurora Tab — Privacy Policy (English)

Effective date: December 19, 2026

Aurora Tab replaces Chrome's New Tab page with a board of bookmark groups. It does **not collect, sell, or share**
personal data and has no analytics, ads, trackers, accounts, or backend server.

- **Your groups, bookmarks, and appearance settings** are stored by Chrome in `chrome.storage.sync`, under your
  Google account's Chrome Sync settings. The developer has no access to them.
- **Icon cache** is stored locally on your device in IndexedDB.
- **Favicons:** for bookmarks without a saved icon, the browser requests an image for the site's domain from
  Google s2 favicons (`https://www.google.com/s2/favicons`), Bitwarden Icons (`https://icons.bitwarden.net/...`),
  Yandex favicon service (`https://favicon.yandex.net/favicon/v2/...`) and directly from the bookmarked site's standard
  icon paths (`/apple-touch-icon.png`, `/favicon.ico`); the largest real icon found is remembered locally to avoid
  repeated lookups. These services receive the site domain and standard HTTP request data such as your IP address.
  If network candidates fail, Chrome's local favicon cache (`_favicon`) is used as a fallback, and finally a local
  monogram is generated. If you provide your own icon URL for a bookmark, the browser loads that image directly from
  the address you specified. DuckDuckGo icons are not used.
- The extension does not read or transmit page contents, browsing history, passwords, or files.

Contact: [GitHub Issues](https://github.com/artur0vi4/AuroraTab/issues) or Telegram [@jamurai](https://t.me/jamurai).
