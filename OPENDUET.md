# OpenDuet Desktop

Локальная ветка openduet/freeze основана на oleyyu/OpenClaudeDesktop 783646d1.
Рабочий каталог — next-4.16336.0/app. Сохраните рядом каталог harness из того же коммита для импорта shell-description.js. Нативный OpenDuet остаётся отдельным проектом.

## Запуск

Из рабочего каталога с Node 26 и npm выполните `npm ci --prefix ../harness`, затем `npm ci`.
Если npm пропустил установку бинарника Electron, выполните `node node_modules/electron/install.js`.

- `npm run dev` запускает Vite на http://127.0.0.1:4319.
- Во втором терминале из того же каталога запустите `npm run dev:electron` для доступа к desktop API. React Fast Refresh работает в renderer. При изменениях main или preload перезапустите Electron.
- `node --test tests/frozen-ui.test.mjs` проверяет комплектность файлов.
- `npm run build && npm start` запускает локальную сборку без Vite-сервера.

Профиль Electron на Mac хранится в ~/Library/Application Support/OpenDuet Desktop.
Этот клиент пока использует backend OpenClaude. Интеграция с DuetRuntime не выполнена.

## Изменения UI

Редактируйте src/generated напрямую. Имя каталога сохранено ради импортов.
Новые компоненты Duet помещайте в src/duet. Светлая и тёмная иконки вкладки взяты из
Claude Desktop 19.28495.1, ion-dist.asar/images/install-hub/claude_duet-icon*.svg.

Ресурсы public/assets и src/frozen-reference скопированы из dist/assets и dist/reference
установленного OpenClaude Desktop 0.3.1. Манифест public/ui-provenance.json описывает
исходный снимок. После собственных правок хеши могут отличаться. Ресурсы предназначены
для локальной работы. Перед распространением проверьте права на них.

Инструменты upstream остались в scripts и ../tools. Команда npm run extract:ui
требует исходные снимки и перезаписывает файлы. Запускайте её в отдельной копии,
переносите только нужные изменения. Обычный цикл разработки от неё не зависит.

## Обновление приложения на этом Mac

Пользовательский LaunchAgent local.openduet.desktop.update проверяет исходники каждые 30 секунд и при входе в macOS. При изменениях собирает приложение локально, подписывает и проверяет его. После установки в /Applications/OpenDuet Desktop.app перезапустите открытое приложение, когда удобно. Предыдущая версия сохраняется в next-4.16336.0/releases/previous-desktop.app.

Лог находится в ~/Library/Logs/local.openduet.desktop.update.log. Повторная регистрация из app — `bash scripts/enable-updates.sh`. Для отключения выгрузите агент через `launchctl bootout gui/$(id -u)/local.openduet.desktop.update` и переместите одноимённый plist из ~/Library/LaunchAgents.

Для локальной упаковки в build/icon.icns скопирован Duet.icns нативного OpenDuet, в build/cowork/smol-bin.arm64.img — одноимённый образ из OpenClaude Desktop 0.3.1. Эти ресурсы остаются на Mac и не входят в Git. При изменениях зависимостей обновите node_modules в соответствующем каталоге.
