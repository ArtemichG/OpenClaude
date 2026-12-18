# OpenDuet Desktop — единый репозиторий OpenClaude

Единственный источник, из которого билдится приложение OpenDuet Desktop
(Electron + замороженный UI OpenClaude Desktop).

- Корень репозитория = приложение (`src/`, `electron/`, `public/`, `index.html`).
- `harness/` — агентное ядро (DeepSeek Harness bridge), бандлится в приложение при упаковке.
- `duet-agent/` — Duet-координатор, тоже бандлится в `Contents/Resources/duet-agent`.
- `scripts/` — сборка/упаковка; extract-инструменты upstream (`prepare-ui.mjs` и др.)
  сохранены для разового извлечения новых компонентов, в обычный цикл не входят.

## Сборка новых версий

Нужны Node 26 и macOS (arm64).

```bash
npm ci --prefix harness
npm ci --prefix duet-agent
npm ci
node node_modules/electron/install.js   # если бинарник Electron не скачался сам
npm run build && npm run build:native && node scripts/prepare-cowork-resource.mjs
OPENDUET_STAGE="$PWD/releases/local/OpenDuet Desktop-darwin-arm64/OpenDuet Desktop.app" \
OPENCLAUDE_SIGN_IDENTITY=- npm run package:local
```

Готовое приложение: `releases/local/OpenDuet Desktop-darwin-arm64/OpenDuet Desktop.app`
(bundle id `local.openduet.desktop`). Локальные бинарники `build/icon.icns` и
`build/cowork/smol-bin.arm64.img` не коммитятся; `prepare-cowork-resource.mjs`
копирует smol-bin из установленного приложения.

Dev: `npm run dev` (Vite :4319) + во втором терминале `npm run dev:electron`.
Проверка заморозки: `npm run check:frozen`.

## Extract → Freeze → Evolve

Extract — upstream-генераторы уже произвели `src/generated/`; Freeze —
код зафиксирован как исходники (включая вендор `src/vendor/shell-description.js`);
Evolve — правки напрямую в `src/generated`, новое — в `src/duet`.
Детали и история: `OPENDUET.md`. Основано на `oleyyu/OpenClaudeDesktop@openduet/freeze`
(next-4.16336.0); старые UI (`old-*`, `new-*`) и extract-снапшоты здесь не живут.
