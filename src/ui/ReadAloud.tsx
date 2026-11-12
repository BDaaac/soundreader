import { useEffect, useRef, useState } from 'react';
import { music } from '../music/controller';
import type { Chapter, Position } from '../core/model';
import type { ReaderView } from '../reader/ReaderView';
export function ReadAloud({
  chapter,
  position,
  reader,
}: {
  chapter?: Chapter;
  position?: Position;
  reader: ReaderView | null;
}) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(1);
  const [state, setState] = useState('');
  const run = useRef(0);
  const available = 'speechSynthesis' in window;
  useEffect(() => {
    if (!available) return;
    const load = () =>
      setVoices(speechSynthesis.getVoices().filter((v) => /^ru/i.test(v.lang)));
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => {
      run.current++;
      speechSynthesis.cancel();
      music.duck(false);
      reader?.speakHighlight('', chapter?.index ?? 0, true);
      speechSynthesis.removeEventListener('voiceschanged', load);
    };
  }, [available, reader, chapter?.index]);
  const stop = () => {
    run.current++;
    speechSynthesis.cancel();
    music.duck(false);
    reader?.speakHighlight('', chapter?.index ?? 0, true);
    setState('');
  };
  const start = () => {
    stop();
    if (!chapter) return;
    const token = ++run.current;
    const sentences = chapter.paragraphs
      .slice(position?.paragraph ?? 0)
      .flatMap((text) =>
        Array.from(
          new Intl.Segmenter('ru', { granularity: 'sentence' }).segment(text),
          (s) => s.segment.trim(),
        ),
      )
      .filter(Boolean);
    let index = 0;
    const next = () => {
      if (token !== run.current) return;
      if (index >= sentences.length) {
        stop();
        setState('Глава прочитана');
        return;
      }
      const utterance = new SpeechSynthesisUtterance(sentences[index]);
      utterance.lang = 'ru-RU';
      utterance.rate = rate;
      utterance.voice =
        voices.find((v) => v.voiceURI === voice) ?? voices[0] ?? null;
      utterance.onstart = () => {
        if (token === run.current) {
          reader?.speakHighlight(
            sentences[index],
            chapter.index,
            index === 0,
            position?.paragraph,
          );
          music.duck(true);
          setState('Читаем вслух');
        }
      };
      utterance.onend = () => {
        index++;
        next();
      };
      utterance.onerror = () => {
        if (token === run.current) {
          stop();
          setState(
            'Голос недоступен. Установите русский голос в настройках Android.',
          );
        }
      };
      speechSynthesis.speak(utterance);
    };
    next();
  };
  if (!available) return <p>Чтение вслух недоступно в этом браузере.</p>;
  return (
    <div className="read-aloud">
      <p className="hint">
        От текущего абзаца до конца главы. Голоса предоставляет устройство;
        некоторые требуют интернет.
      </p>
      <label>
        Русский голос
        <select value={voice} onChange={(e) => setVoice(e.target.value)}>
          <option value="">Голос устройства</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Скорость
        <input
          type="range"
          min="0.5"
          max="2"
          step="0.1"
          value={rate}
          onChange={(e) => setRate(Number(e.target.value))}
        />
      </label>
      <button onClick={start} disabled={!chapter?.paragraphs.length}>
        Читать вслух
      </button>
      <button
        onClick={() => {
          if (speechSynthesis.paused) {
            speechSynthesis.resume();
            music.duck(true);
            setState('Читаем вслух');
          } else {
            speechSynthesis.pause();
            music.duck(false);
            setState('Пауза');
          }
        }}
      >
        Пауза / продолжить
      </button>
      <button onClick={stop}>Остановить</button>
      {state && <p role="status">{state}</p>}
    </div>
  );
}
