# Mobile reader v2

## Intent and visual direction

Android Chrome is the primary surface. All seven local ReadEra references were inspected: the useful patterns are book-first list rows, a persistent bookmark target, native selection, a unified book panel and a separation between reading and configuration. References remain untracked in `.local/readera-ref/`.

Keep SoundReader's indigo identity: Day canvas #f8f9fc, ink #202839, Night canvas #192131, Night ink #e5e9f2, Sepia #f3e8d3, Black #000000. Reuse existing accent and surface tokens. Golos Text is the UI face; PT Serif, Literata and Golos remain reading options. Text is left aligned by default, with optional justification and Russian hyphenation. Lists use quiet dividers and compact metadata; controls have at least 44px touch targets. Book covers carry the visual emphasis.

## Feature parity (implementation checklist)

| Reference pattern | SoundReader implementation | Status |
| --- | --- | --- |
| Library list + quick actions | Default list; favourite, planned, completed, collections, details | Planned |
| Navigation drawer | Reading, all, favourites, planned, completed, authors, series where available, collections, formats, trash; counts | Planned |
| Collections and trash | IndexedDB collections, reversible deletion, explicit empty action | Planned |
| Book details | Metadata, size, progress, time, annotation counts | Planned |
| Selection popup | Native handles; copy, quote, note, Web Share/copy fallback | Planned |
| Persistent highlighted quotes | Chapter text offsets and EPUB CFI, Dexie records, reapply on load | Planned |
| Bookmark ribbon | Current position toggle, jump/delete in book panel | Planned |
| Book panel tabs | Contents (existing virtualization), bookmarks, quotes and notes | Planned |
| Reader settings | Page/scroll, weight, size, leading, margins, font, justification, themes, wake lock | Planned |
| Reading navigation | Preserve existing center/edge/swipe and Back behavior | Existing; regression required |
| Settings split | Reading/appearance, analysis, music, storage on full-screen page | Planned |
| Scene sheet | Current scene and playback only, settings link, mini-player | Planned |
| In-book search | Existing chapter search | Existing; exact match highlighting optional |

## Navigation

Library → drawer → filtered library / collections / trash.
Library → book details → reader.
Reader → book panel (contents / bookmarks / quotes) → anchored location.
Reader → appearance; reader → scene/playback → settings.
Library → settings. Android Back closes a panel before leaving the reader.

## Phone wireframes

```text
LIBRARY                     DRAWER
☰  Все книги       ⌕ ⋮       SoundReader
Книг: 8       sort / grid    Читаю сейчас        2
┌cover┐ Название             Все книги           8
│     │ Автор               Избранное           3
└─────┘ EPUB · 240 КБ        Буду читать         2
        ━━━━━─── 64%        Прочитано           1
        ☆  ◷  ✓  +  ⋮       Авторы / Серии
────────────────────────    Коллекции / Форматы
                 + книга    Корзина             1

READER                      BOOK PANEL
                       ♧    ← Название книги
  Текст книги…              Содержание Закладки Цитаты
  [выделенный текст]        «Сохранённый фрагмент…»
  Копировать Цитата         Моя заметка          ⋮
  Заметка Поделиться        ─────────────────────
  …                         Переход по нажатию
      1 из 4 · 12%     ☰

SETTINGS                    SCENE / MUSIC
← Настройки                 Настроение / место
Чтение / Внешний вид        Напряжение ━━━━━
Анализ сцен (Gemini)        Карта главы ▁▃▅▂
  ключ, модель, согласие    Окружение
  статус, импорт, повтор   ▶  следующий  замок
  лимиты и использование  Музыка / фон ━━━━━
Музыка                     Настройки музыки и анализа
  библиотека, переходы
Хранилище
```

## Verification plan

Use only generated fixture books for committed screenshots. Capture every new state in Day/Night at Pixel 7 and desktop 1440, store in `docs/screens/v2/`; compare local contact sheets with the seven references. Run migration/data model tests and real CDP touch interaction scenarios, then all seven project checks. Record actual results and differences here after implementation; this checklist is not a completion claim.
