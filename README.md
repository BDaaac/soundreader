# SoundReader

Локальная читалка EPUB, FB2 и TXT с анализом сцен Gemini и музыкой из вашей библиотеки. Книги, позиции, результаты анализа и музыкальные палитры хранятся на устройстве. Интерфейс на русском.

## Запуск

Нужны Node.js 24+ и актуальный Chrome / Edge. Для выбора музыкальной папки требуется Chromium и HTTPS либо localhost.

```sh
git submodule update --init --recursive
npm ci
npm run dev
```

Откройте адрес Vite, добавьте книгу и читайте. В настройках можно добавить собственный API-ключ Gemini, выбрать модель и включить анализ после уведомления об отправке текста. По умолчанию облачный анализ выключен. Бесплатный тариф Google может использовать переданные данные для улучшения продуктов.

Для разработки можно скопировать `.env.example` в `.env.local` и указать `VITE_GEMINI_API_KEY`. Не публикуйте сборки с настоящим ключом; для обычного использования вводите ключ через настройки браузера.

## Музыка

Подготовьте папку по [общему контракту](docs/MUSIC_CONTRACT.md): `library.json`, `ambient.json`, подпапки `bgm/` и `ambient/`. Выберите её в панели сцены. Приложение воспроизводит только `reviewed: true` и `rating >= 0`, без вокала для BGM. Проанализируйте хотя бы одну главу и нажмите «Включить звук». Музыка и окружение имеют отдельные громкости и выключатели.

«Аналитика и палитра» показывает распределение ситуаций, миров и окружения, экспортирует `demand.json`, позволяет пересоздать палитру, закрепить/запретить треки и назначить лейтмотивы. Аудиофайлы в репозитории отсутствуют. Python-инструменты подготовки библиотеки разрабатываются отдельно.

## Проверки

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:prod
npm run format:check
```

`test:e2e:prod` запускает проверку офлайн-чтения на готовой production-сборке. E2E генерирует EPUB и синтетические WAV в ходе теста, Gemini заменён сетевым mock. Реальная книга и музыка в тестовые артефакты не включаются.

PWA устанавливается из меню браузера после `npm run build` / `npm run preview` или размещения `dist/` на HTTPS-сервере. Обновления активируются при следующем запуске, не прерывая чтение.

Подробности: [архитектура](docs/ARCHITECTURE.md), [передача проекта](docs/HANDOFF.md), [отчёт о skills](docs/SKILLS_REPORT.md).

## Анализ EPUB без браузера

```sh
npm run analyze:book -- --book "C:/path/book.epub" --from 1 --to 200 --out "C:/path/output/passivki" --budget 150 --packet-size 3
```

Ключ берётся из игнорируемого `.env.local` (`VITE_GEMINI_API_KEY`). Повтор той же команды продолжает сохранённый запуск; лимит запросов не сбрасывается. Модель по умолчанию и для пакетного анализа — `gemini-3.5-flash-lite`. Настроенные 500 запросов/день — оценка пользователя, не подтверждённая квота ключа; доступны флаги `--rpm`, `--rpd`, `--tpm`. Для повторного анализа отдельных разделов добавьте `--sections 13,55 --reanalyze`: остальные результаты сохранятся.

В панели сцен открытой книги выберите «Импорт анализа JSON» и файл `analysis-001-200.json`. Проверяются хеш книги, разделы и схема; автоматический анализ выключается, результаты доступны без новых запросов. Подробности, измерения и ограничения: [PROMPT_DESIGN](docs/PROMPT_DESIGN.md) и [ANALYSIS_BUDGET](docs/ANALYSIS_BUDGET.md).

For factual editorial corrections, `--review-notes notes.json --reanalyze --sections 30,46` accepts a JSON object mapping section numbers to short review observations. Notes are sent separately from the source and recorded in the request ledger; corrected-sample quality is not an unbiased accuracy estimate for untouched sections.
