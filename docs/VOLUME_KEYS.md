# Листание кнопками громкости (`VOLUME_KEYS`)

## 1. Что возможно и что невозможно в браузере (Chrome на Android)

### Как работают аппаратные кнопки `+` / `−` на Android

1. **Десктопные браузеры, внешние Bluetooth-пульты/педали и кастомные WebView** доставляют в DOM стандартные события `keydown` со значениями `event.key`:
   - `'AudioVolumeDown'` (или устаревшее `'VolumeDown'`)
   - `'AudioVolumeUp'` (или устаревшее `'VolumeUp'`)
2. **Штатный Chrome на Android (включая установленную PWA / WebAPK)** перехватывает физические качельки громкости телефона (`KEYCODE_VOLUME_UP = 24`, `KEYCODE_VOLUME_DOWN = 25`) на уровне оболочки браузера и ОС Android для управления системным аудиопотоком (медиа или звонок). Chrome **не пробрасывает** нажатия боковых кнопок громкости телефона в JavaScript веб-страницы.
3. **Почему мы не используем «хаки» с тихим `<audio>`:**
   - В современных версиях Chrome на Android свойство `HTMLMediaElement.volume` отражает только программный множитель внутри вкладки (всегда `1.0`) и не меняется при нажатии физических кнопок громкости ОС.
   - Постоянно проигрываемый пустой аудиопоток вызывает появление системного ползунка громкости поверх текста книги, мешает фоновой музыке/подкастам, блокирует спящий режим аудиомикшера и расходует батарею.

### Итог

- В чистой PWA в Chrome на Android работают:
  - тапы по левому/правому краю и свайпы;
  - Bluetooth-кнопки/кольца-кликеры, отправляющие `AudioVolumeUp`/`AudioVolumeDown`, `PageUp`/`PageDown` или `ArrowLeft`/`ArrowRight`;
  - перехват `AudioVolumeUp`/`AudioVolumeDown` в браузерах/оболочках, которые пробрасывают `KeyboardEvent`.
- Чтобы физические кнопки громкости самого телефона листали страницы в Android без системного ползунка громкости, нужна минимальная обёртка **Capacitor Android** (см. раздел 3), которая перехватывает `KEYCODE_VOLUME_UP` / `KEYCODE_VOLUME_DOWN` в `MainActivity` и отправляет в веб-приложение событие `soundreader:volumekey`. Веб-часть уже полностью готова и слушает это событие.

---

## 2. Реализация на стороне веб-приложения (уже встроено)

### Настройки чтения (`src/ui/preferences.ts`, `src/ui/ReadingSettings.tsx`)

- **«Листать кнопками громкости»** (`volumeKeys: boolean`, по умолчанию `true`).
- **«Инвертировать»** (`invertVolumeKeys: boolean`, по умолчанию `false`):
  - По умолчанию: `Громкость −` (`AudioVolumeDown` / `down`) → **следующая страница (`next`)**, `Громкость +` (`AudioVolumeUp` / `up`) → **предыдущая страница (`prev`)**.
  - При включённой инверсии: `Громкость −` → `prev`, `Громкость +` → `next`.

### Где обрабатываются события (`src/reader/keyboard.ts`, `src/ui/Reading.tsx`, `src/reader/ReaderView.ts`)

1. **DOM `keydown` (`pageKey`):**
   - Слушается как на основном `window` (когда открыт экран чтения), так и внутри same-origin `iframe` глав EPUB/FB2.
   - `event.preventDefault()` вызывается **только** тогда, когда открыта читалка, включена настройка «Листать кнопками громкости» и нет блокирующих условий.
2. **Кастомное событие нативной обёртки (`soundreader:volumekey`):**
   - Слушается на `window`:
     ```ts
     window.dispatchEvent(
       new CustomEvent('soundreader:volumekey', {
         detail: { direction: 'down' }, // или 'up', либо просто detail: 'down' | 'up'
       }),
     );
     ```
3. **Когда кнопки громкости НЕ перехватываются (остаются громкостью):**
   - Вне экрана чтения (в библиотеке, статистике, общих настройках).
   - Если выключен тумблер «Листать кнопками громкости» (`volumeKeys === false`).
   - Если активна **озвучка вслух** (`ReadAloud` играет или открыта панель `.speech-bar`) — тогда кнопки громкости регулируют громкость речи.
   - Если открыто любое модальное окно/шторка (`dialog[open]`: быстрые настройки `Аа`, оглавление, закладки, заметки, сноска) или фокус находится в интерактивном элементе (`input`, `textarea`, `select`, `button`, `[contenteditable="true"]`).
4. **Синхронизация состояния с нативной обёрткой:**
   - Пока открыта читалка, `Reading.tsx` поддерживает атрибут `document.documentElement.dataset.volumePaging = 'true' | 'false'` и при наличии нативного моста вызывает `window.SoundReaderNative?.setVolumePaging?.(active)`.

---

## 3. Минимальная обёртка Capacitor Android (готовый рецепт, без включения в сборку без подтверждения)

Когда потребуется собрать APK для телефона с поддержкой физических качелек громкости:

### Шаг 1. Инициализация Capacitor (локально или в отдельной ветке)

```bash
npm install -D @capacitor/cli
npm install @capacitor/core @capacitor/android
npx cap init "SoundReader" "app.soundreader.reader" --web-dir dist
npm run build
npx cap add android
```

### Шаг 2. Перехват `KEYCODE_VOLUME_UP` / `KEYCODE_VOLUME_DOWN` в `MainActivity.java`

Файл `android/app/src/main/java/app/soundreader/reader/MainActivity.java`:

```java
package app.soundreader.reader;

import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean volumePagingEnabled = false;

    public class SoundReaderBridge {
        @JavascriptInterface
        public void setVolumePaging(boolean enabled) {
            volumePagingEnabled = enabled;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        webView.addJavascriptInterface(new SoundReaderBridge(), "SoundReaderNative");
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        if (volumePagingEnabled &&
            (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                String dir = (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) ? "down" : "up";
                String js = "window.dispatchEvent(new CustomEvent('soundreader:volumekey',{detail:{direction:'" + dir + "'}}));";
                getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
            }
            // Поглощаем и ACTION_DOWN, и ACTION_UP, чтобы Android не показывал системный ползунок громкости
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
```

### Как это работает

1. Когда пользователь открывает книгу в читалке (и не запущена озвучка вслух и не открыта шторка настроек), `Reading.tsx` вызывает `window.SoundReaderNative?.setVolumePaging?.(true)`.
2. `MainActivity` перехватывает `KEYCODE_VOLUME_DOWN` / `KEYCODE_VOLUME_UP`, не даёт системному окну громкости всплыть поверх книги и отправляет `CustomEvent('soundreader:volumekey', { detail: { direction: 'down' | 'up' } })`.
3. Веб-приложение получает событие и вызывает `pageKey` / `volumeKeyDirection`, перелистывая страницу с учётом настройки «Инвертировать».
4. Как только пользователь запускает озвучку («Вслух»), открывает шторку настроек или выходит в библиотеку, `Reading.tsx` вызывает `window.SoundReaderNative?.setVolumePaging?.(false)`, и кнопки громкости снова управляют системной громкостью Android.
