# Навыки для мобильного интерфейса

Дата исследования: 12 ноября 2026. Работа выполнялась одним исполнителем, без субагентов.

## Поиск

Прочитаны локальные `find-skills` и `frontend-design`. Сначала открыт [каталог skills.sh](https://skills.sh/), затем выполнены `npx skills find "mobile web accessibility pwa animation icons"`, `npx skills find "pwa"`, `npx skills find "icons animation"`, `npx skills find "mobile design"`.

- [web-design-guidelines](https://skills.sh/vercel-labs/agent-skills/web-design-guidelines): примерно 850 тысяч установок в результатах поиска. Официальный репозиторий Vercel, около 33,9 тысяч звёзд на просмотренной странице GitHub. Установлен локально командой `npx skills add vercel-labs/agent-skills --skill web-design-guidelines -y`; файл и lock записаны в git.
- `frontend-design`: уже установлен в `.agents/skills/frontend-design`, повторно не устанавливался.
- Поиск PWA предложил `alinaqi/maggy@pwa-development` (4,4 тысячи установок), `curiositech/some_claude_skills@pwa-expert` (561). Не установлены: сервис-воркер и офлайн-хранилище уже существуют, задача требует проверить интеграцию, а не заменить архитектуру.
- Поиск анимации и иконок предложил `jakubkrehel/skills@better-ui` (46,4 тысячи), `iart-ai/web-animation-skills@svg-animation` (3,6 тысячи), `dylantarre/animation-principles@icons-badges` (586). Не установлены: нужны короткие переходы и готовые открытые иконки, не генерация анимационной графики.
- В выдаче мобильного UX также встречались навыки с одной установкой; они не выбраны без подтверждённой репутации. Каталог показывал `design-mobile-apps`, `ui-ux-pro-max`; дополнительные наборы не установлены, поскольку выбранные навыки уже покрывают дизайн и аудит веб-интерфейса.

Числа относятся к просмотренной выдаче, не являются оценкой качества сами по себе.

## Реальное применение

| Навык                 | Где применён                                                   | Наблюдаемый результат                                                                                                                         |
| --------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| find-skills           | Исследование выше                                              | Выбран один дополнительный навык; ненужные PWA/анимационные пакеты не добавлены                                                               |
| frontend-design       | `DESIGN_MOBILE.md`, Library, BookCover, mobile.css             | План и эскизы записаны до кода; собственные типографические обложки; компактная полка и чтение без постоянных боковых панелей                 |
| web-design-guidelines | Sheet, Contents, ReadingSettings, mobile.css, визуальные тесты | Нативные диалоги, имена кнопок с иконками, видимый фокус, 44 px цели, безопасные отступы, reduced motion; максимум 24 строки оглавления в DOM |

Рекомендации Vercel прочитаны из [актуального исходника](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md). Это руководство применено к принадлежащим задаче UI-файлам. Дополнительно проверена документация Lucide через Context7: используются именованные импорты и декоративные SVG с `aria-hidden`; имя действия находится на кнопке.

## Материалы и ограничения

Lucide — открытые иконки; PT Serif, Literata, Golos Text — локальные пакеты Fontsource, кириллица и латиница включаются Vite в сборку. Лицензии шрифтов находятся в `public/fonts/`. Обложки ReadEra, его логотип, название и точные цвета не используются. Скриншоты и измерения перечислены в `docs/screens/README.md` и `HANDOFF.md`; никакие результаты физических испытаний на телефоне или проверки экранным диктором не подразумеваются.

## V2 — reader parity and daily reading (2026-11-12)

Repeated the skills.sh leaderboard review and CLI searches requested for v2:
`e-reader reading UX`, `android material mobile`, `design tokens`, `ui polish critique`, `text selection annotation`, `indexeddb`.

| Area                    | Found and decision                                                                                                                                            | Applied / measured impact                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading UX              | Existing anthropics/frontend-design (1.1M installs in search); ereader-annotations (1 install) is an extraction tool, not reader implementation               | Existing frontend-design retained: design plan committed before implementation; book covers, indigo tokens, left aligned reading defaults and compact list rows preserved                                                                             |
| Android UI              | [wshobson/agents mobile-android-design](https://skills.sh/wshobson/agents/mobile-android-design), 26.1K installs; GitHub API reported 42,430 repository stars | Installed project-locally only; `.agents/skills/mobile-android-design/SKILL.md` and its details read. Applied modal drawer, selected tonal state, 52px drawer rows and 48px quick-action targets. No Kotlin/Compose code used                         |
| Tokens                  | julianoczkowski/designer-skills design-tokens (6.1K), existing frontend-design; impeccable also surfaced                                                      | No additional install. Existing four-theme semantic tokens already cover the task; no impact from the uninstalled candidates                                                                                                                          |
| Polish / critique       | pbakaus/impeccable (401.2K), ui-taste (1.1M), checklist-design (1.2K)                                                                                         | No additional install; existing frontend-design and web-design-guidelines were sufficient. Screenshot critique corrected a wrapped spacing stepper, full-width drawer, collection labels and selection toolbar. No impact from uninstalled candidates |
| Selection / annotations | Mostly PDF SDK skills unrelated to Foliate; no useful matching skill found                                                                                    | No install, no skill impact. Used local Foliate getCFI implementation, DOM Range offsets and CSS Highlights; real CDP long press tests cover persistence                                                                                              |
| IndexedDB               | cap-go capacitor-offline-first (1.1K) is Capacitor oriented; devfirexyz dexiejs (82 installs) has limited adoption                                            | No install, no skill impact. Consulted current official Dexie source via Context7; transactional v1→v2 migration and preservation tested                                                                                                              |
| Web interface review    | Existing [web-design-guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), source fetched again                | Named icon controls, native dialogs, saved-state feedback, destructive confirmation, bounded 24-row TOC and theme checks. Automated checks are not a screen-reader certification                                                                      |

The new skill's impact is specific layout guidance, not a claim of native Android behavior. Native wallpaper colors, Android file association and installed-app share affordances depend on browser/OS support. All work in this dispatch was performed by one worker; no delegated workers were used.
