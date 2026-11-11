# Скриншоты мобильного интерфейса

Все 204 PNG созданы Playwright из `tests/fixture.ts` и синтетического звукового сигнала из `tests/music-fixture.ts`. Здесь нет текста или изображений из Passivki. Файлы сохранены в Chromium, масштаб 1; iPhone здесь обозначает размер окна, а не сертификацию Safari.

- Pixel 7: 412 × 839 (основной телефон).
- iPhone 14: 390 × 664 (область страницы с браузерными панелями по профилю Playwright).
- Desktop: 1440 × 1000.
- Темы: День, Сепия, Ночь, Чёрная; 17 состояний на каждый размер и тему.

Повторная генерация в PowerShell: `$env:CAPTURE_UI='1'; npm run test:e2e`. Без этой переменной визуальные сценарии пропускаются, функциональные выполняются. Скриншоты сравниваются визуально; это не пиксельные golden-тесты.

При просмотре контактных листов всех 12 сочетаний исправлены низкий контраст удаления в тёмных темах и пересечение подписи библиотеки с FAB на низком экране. Полноразмерно проверены чтение, панели, оформление, сцена, настройки, сетка и мини-проигрыватель. E2E проверяет горизонтальное переполнение при каждом снимке; отдельный тест измеряет контраст токенов и зоны касания в листе оформления. Фокус диалога, Escape, Android Back и альбомная ориентация проверены функционально. Это не полный аудит WCAG или проверка экранным диктором.

Снимки обновлены после исправлений независимого ревью: подписи не мельче 12px, настоящее полужирное начертание чтения, оглавление без двойной нумерации и меню библиотеки. Прогон с CDP-жестами и всеми матрицами: 34 сценария прошли.

## pixel7

| Состояние              | День                                        | Сепия                                       | Ночь                                       | Чёрная                                      |
| ---------------------- | ------------------------------------------- | ------------------------------------------- | ------------------------------------------ | ------------------------------------------- |
| Пустая библиотека      | [PNG](pixel7/light-empty.png)               | [PNG](pixel7/sepia-empty.png)               | [PNG](pixel7/dark-empty.png)               | [PNG](pixel7/black-empty.png)               |
| Чтение без панелей     | [PNG](pixel7/light-reader.png)              | [PNG](pixel7/sepia-reader.png)              | [PNG](pixel7/dark-reader.png)              | [PNG](pixel7/black-reader.png)              |
| Панели чтения          | [PNG](pixel7/light-chrome.png)              | [PNG](pixel7/sepia-chrome.png)              | [PNG](pixel7/dark-chrome.png)              | [PNG](pixel7/black-chrome.png)              |
| Оформление             | [PNG](pixel7/light-appearance.png)          | [PNG](pixel7/sepia-appearance.png)          | [PNG](pixel7/dark-appearance.png)          | [PNG](pixel7/black-appearance.png)          |
| Оглавление             | [PNG](pixel7/light-contents.png)            | [PNG](pixel7/sepia-contents.png)            | [PNG](pixel7/dark-contents.png)            | [PNG](pixel7/black-contents.png)            |
| Сцена                  | [PNG](pixel7/light-scene.png)               | [PNG](pixel7/sepia-scene.png)               | [PNG](pixel7/dark-scene.png)               | [PNG](pixel7/black-scene.png)               |
| Импорт музыки          | [PNG](pixel7/light-music.png)               | [PNG](pixel7/sepia-music.png)               | [PNG](pixel7/dark-music.png)               | [PNG](pixel7/black-music.png)               |
| Воспроизведение        | [PNG](pixel7/light-music-playing.png)       | [PNG](pixel7/sepia-music-playing.png)       | [PNG](pixel7/dark-music-playing.png)       | [PNG](pixel7/black-music-playing.png)       |
| Мини-проигрыватель     | [PNG](pixel7/light-mini-player.png)         | [PNG](pixel7/sepia-mini-player.png)         | [PNG](pixel7/dark-mini-player.png)         | [PNG](pixel7/black-mini-player.png)         |
| Аналитика без анализа  | [PNG](pixel7/light-analytics.png)           | [PNG](pixel7/sepia-analytics.png)           | [PNG](pixel7/dark-analytics.png)           | [PNG](pixel7/black-analytics.png)           |
| Поиск в книге          | [PNG](pixel7/light-book-search.png)         | [PNG](pixel7/sepia-book-search.png)         | [PNG](pixel7/dark-book-search.png)         | [PNG](pixel7/black-book-search.png)         |
| Меню чтения            | [PNG](pixel7/light-reader-menu.png)         | [PNG](pixel7/sepia-reader-menu.png)         | [PNG](pixel7/dark-reader-menu.png)         | [PNG](pixel7/black-reader-menu.png)         |
| Настройки              | [PNG](pixel7/light-settings.png)            | [PNG](pixel7/sepia-settings.png)            | [PNG](pixel7/dark-settings.png)            | [PNG](pixel7/black-settings.png)            |
| Сетка библиотеки       | [PNG](pixel7/light-library.png)             | [PNG](pixel7/sepia-library.png)             | [PNG](pixel7/dark-library.png)             | [PNG](pixel7/black-library.png)             |
| Список библиотеки      | [PNG](pixel7/light-list.png)                | [PNG](pixel7/sepia-list.png)                | [PNG](pixel7/dark-list.png)                | [PNG](pixel7/black-list.png)                |
| О книге                | [PNG](pixel7/light-book-menu.png)           | [PNG](pixel7/sepia-book-menu.png)           | [PNG](pixel7/dark-book-menu.png)           | [PNG](pixel7/black-book-menu.png)           |
| Подтверждение удаления | [PNG](pixel7/light-delete-confirmation.png) | [PNG](pixel7/sepia-delete-confirmation.png) | [PNG](pixel7/dark-delete-confirmation.png) | [PNG](pixel7/black-delete-confirmation.png) |

## iphone14

| Состояние              | День                                          | Сепия                                         | Ночь                                         | Чёрная                                        |
| ---------------------- | --------------------------------------------- | --------------------------------------------- | -------------------------------------------- | --------------------------------------------- |
| Пустая библиотека      | [PNG](iphone14/light-empty.png)               | [PNG](iphone14/sepia-empty.png)               | [PNG](iphone14/dark-empty.png)               | [PNG](iphone14/black-empty.png)               |
| Чтение без панелей     | [PNG](iphone14/light-reader.png)              | [PNG](iphone14/sepia-reader.png)              | [PNG](iphone14/dark-reader.png)              | [PNG](iphone14/black-reader.png)              |
| Панели чтения          | [PNG](iphone14/light-chrome.png)              | [PNG](iphone14/sepia-chrome.png)              | [PNG](iphone14/dark-chrome.png)              | [PNG](iphone14/black-chrome.png)              |
| Оформление             | [PNG](iphone14/light-appearance.png)          | [PNG](iphone14/sepia-appearance.png)          | [PNG](iphone14/dark-appearance.png)          | [PNG](iphone14/black-appearance.png)          |
| Оглавление             | [PNG](iphone14/light-contents.png)            | [PNG](iphone14/sepia-contents.png)            | [PNG](iphone14/dark-contents.png)            | [PNG](iphone14/black-contents.png)            |
| Сцена                  | [PNG](iphone14/light-scene.png)               | [PNG](iphone14/sepia-scene.png)               | [PNG](iphone14/dark-scene.png)               | [PNG](iphone14/black-scene.png)               |
| Импорт музыки          | [PNG](iphone14/light-music.png)               | [PNG](iphone14/sepia-music.png)               | [PNG](iphone14/dark-music.png)               | [PNG](iphone14/black-music.png)               |
| Воспроизведение        | [PNG](iphone14/light-music-playing.png)       | [PNG](iphone14/sepia-music-playing.png)       | [PNG](iphone14/dark-music-playing.png)       | [PNG](iphone14/black-music-playing.png)       |
| Мини-проигрыватель     | [PNG](iphone14/light-mini-player.png)         | [PNG](iphone14/sepia-mini-player.png)         | [PNG](iphone14/dark-mini-player.png)         | [PNG](iphone14/black-mini-player.png)         |
| Аналитика без анализа  | [PNG](iphone14/light-analytics.png)           | [PNG](iphone14/sepia-analytics.png)           | [PNG](iphone14/dark-analytics.png)           | [PNG](iphone14/black-analytics.png)           |
| Поиск в книге          | [PNG](iphone14/light-book-search.png)         | [PNG](iphone14/sepia-book-search.png)         | [PNG](iphone14/dark-book-search.png)         | [PNG](iphone14/black-book-search.png)         |
| Меню чтения            | [PNG](iphone14/light-reader-menu.png)         | [PNG](iphone14/sepia-reader-menu.png)         | [PNG](iphone14/dark-reader-menu.png)         | [PNG](iphone14/black-reader-menu.png)         |
| Настройки              | [PNG](iphone14/light-settings.png)            | [PNG](iphone14/sepia-settings.png)            | [PNG](iphone14/dark-settings.png)            | [PNG](iphone14/black-settings.png)            |
| Сетка библиотеки       | [PNG](iphone14/light-library.png)             | [PNG](iphone14/sepia-library.png)             | [PNG](iphone14/dark-library.png)             | [PNG](iphone14/black-library.png)             |
| Список библиотеки      | [PNG](iphone14/light-list.png)                | [PNG](iphone14/sepia-list.png)                | [PNG](iphone14/dark-list.png)                | [PNG](iphone14/black-list.png)                |
| О книге                | [PNG](iphone14/light-book-menu.png)           | [PNG](iphone14/sepia-book-menu.png)           | [PNG](iphone14/dark-book-menu.png)           | [PNG](iphone14/black-book-menu.png)           |
| Подтверждение удаления | [PNG](iphone14/light-delete-confirmation.png) | [PNG](iphone14/sepia-delete-confirmation.png) | [PNG](iphone14/dark-delete-confirmation.png) | [PNG](iphone14/black-delete-confirmation.png) |

## desktop

| Состояние              | День                                         | Сепия                                        | Ночь                                        | Чёрная                                       |
| ---------------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------------- | -------------------------------------------- |
| Пустая библиотека      | [PNG](desktop/light-empty.png)               | [PNG](desktop/sepia-empty.png)               | [PNG](desktop/dark-empty.png)               | [PNG](desktop/black-empty.png)               |
| Чтение без панелей     | [PNG](desktop/light-reader.png)              | [PNG](desktop/sepia-reader.png)              | [PNG](desktop/dark-reader.png)              | [PNG](desktop/black-reader.png)              |
| Панели чтения          | [PNG](desktop/light-chrome.png)              | [PNG](desktop/sepia-chrome.png)              | [PNG](desktop/dark-chrome.png)              | [PNG](desktop/black-chrome.png)              |
| Оформление             | [PNG](desktop/light-appearance.png)          | [PNG](desktop/sepia-appearance.png)          | [PNG](desktop/dark-appearance.png)          | [PNG](desktop/black-appearance.png)          |
| Оглавление             | [PNG](desktop/light-contents.png)            | [PNG](desktop/sepia-contents.png)            | [PNG](desktop/dark-contents.png)            | [PNG](desktop/black-contents.png)            |
| Сцена                  | [PNG](desktop/light-scene.png)               | [PNG](desktop/sepia-scene.png)               | [PNG](desktop/dark-scene.png)               | [PNG](desktop/black-scene.png)               |
| Импорт музыки          | [PNG](desktop/light-music.png)               | [PNG](desktop/sepia-music.png)               | [PNG](desktop/dark-music.png)               | [PNG](desktop/black-music.png)               |
| Воспроизведение        | [PNG](desktop/light-music-playing.png)       | [PNG](desktop/sepia-music-playing.png)       | [PNG](desktop/dark-music-playing.png)       | [PNG](desktop/black-music-playing.png)       |
| Мини-проигрыватель     | [PNG](desktop/light-mini-player.png)         | [PNG](desktop/sepia-mini-player.png)         | [PNG](desktop/dark-mini-player.png)         | [PNG](desktop/black-mini-player.png)         |
| Аналитика без анализа  | [PNG](desktop/light-analytics.png)           | [PNG](desktop/sepia-analytics.png)           | [PNG](desktop/dark-analytics.png)           | [PNG](desktop/black-analytics.png)           |
| Поиск в книге          | [PNG](desktop/light-book-search.png)         | [PNG](desktop/sepia-book-search.png)         | [PNG](desktop/dark-book-search.png)         | [PNG](desktop/black-book-search.png)         |
| Меню чтения            | [PNG](desktop/light-reader-menu.png)         | [PNG](desktop/sepia-reader-menu.png)         | [PNG](desktop/dark-reader-menu.png)         | [PNG](desktop/black-reader-menu.png)         |
| Настройки              | [PNG](desktop/light-settings.png)            | [PNG](desktop/sepia-settings.png)            | [PNG](desktop/dark-settings.png)            | [PNG](desktop/black-settings.png)            |
| Сетка библиотеки       | [PNG](desktop/light-library.png)             | [PNG](desktop/sepia-library.png)             | [PNG](desktop/dark-library.png)             | [PNG](desktop/black-library.png)             |
| Список библиотеки      | [PNG](desktop/light-list.png)                | [PNG](desktop/sepia-list.png)                | [PNG](desktop/dark-list.png)                | [PNG](desktop/black-list.png)                |
| О книге                | [PNG](desktop/light-book-menu.png)           | [PNG](desktop/sepia-book-menu.png)           | [PNG](desktop/dark-book-menu.png)           | [PNG](desktop/black-book-menu.png)           |
| Подтверждение удаления | [PNG](desktop/light-delete-confirmation.png) | [PNG](desktop/sepia-delete-confirmation.png) | [PNG](desktop/dark-delete-confirmation.png) | [PNG](desktop/black-delete-confirmation.png) |
