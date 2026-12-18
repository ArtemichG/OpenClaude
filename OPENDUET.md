# OpenDuet Desktop

Единый репозиторий OpenClaude (fork `ArtemichG/OpenClaudeDesktop`, ветка `main`).
Корень = бывшая `next-4.16336.0/app`; рядом `harness/` и `duet-agent/`.
Старые сРеи `old-2.31226.0`/`new-2.42304.0` и upstream extract-снапшоты (`reference/`)
в репозиторий не перенесены: они остаются у upstream `oleyyu/OpenClaudeDesktop`.

## Extract → Freeze → Evolve

- **Extract** (upstream, разово): генераторы в `scripts/` превратили Claude Desktop
  в `src/generated/` + `public/assets`.
- **Freeze**: generated, `public/assets`, `src/frozen-reference` — обычные исходники.
  Импорт `harness/.../shell-description.js` вендорен в `src/vendor/shell-description.js`.
  Рантайм-пути к ядру (`../harness/bin/...`, `../duet-agent`) резолвятся из корня
  репозитория и бандлятся упаковщиком в `Contents/Resources/`.
- **Evolve**: `src/generated` напрямую, новое Duet — в `src/duet`.
  `extract:ui` — только в отдельной копии ради нового компонента.

## Запуск и сборка

См. `README.md`. Коротко: `npm ci --prefix harness && npm ci`, dev — `npm run dev`
+ `npm run dev:electron`, прод — `npm run build` + `npm run package:local`
с `OPENDUET_STAGE` на local-стейдж (bundle/sign скрипты ждут именно его).

Профиль Electron: `~/Library/Application Support/OpenDuet Desktop`.
Автообновление на этом Mac: `bash scripts/enable-updates.sh` (LaunchAgent
`local.openduet.desktop.update`, каждые 30 секунд собирает при изменениях в
`releases/local`, бэкап — `releases/previous-desktop.app`).
