import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  SkipForward,
  Volume2,
  ChevronRight,
} from 'lucide-react';
import { music } from '../music/controller';
import type { Chapter, Position } from '../core/model';
import type { ReaderView } from '../reader/ReaderView';
import { Sheet } from './Sheet';
export function ReadAloud({
  chapters,
  position,
  reader,
  open,
  close,
  reopen,
  chrome,
  onStart,
  onActiveChange,
}: {
  chapters: Chapter[];
  position?: Position;
  reader: ReaderView | null;
  open: boolean;
  close: () => void;
  reopen: () => void;
  chrome: boolean;
  onStart: () => void;
  onActiveChange?: (active: boolean) => void;
}) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(1);
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  useEffect(() => {
    onActiveChange?.(state !== 'idle');
  }, [state, onActiveChange]);
  const [message, setMessage] = useState('');
  const [picker, setPicker] = useState(false);
  const run = useRef(0);
  const nextSentence = useRef<() => void>(() => {});
  const options = useRef({ rate, voice, voices });
  options.current = { rate, voice, voices };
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
      reader?.speakHighlight('', 0, true);
      speechSynthesis.removeEventListener('voiceschanged', load);
    };
  }, [available, reader]);
  const stop = () => {
    run.current++;
    speechSynthesis.cancel();
    music.duck(false);
    reader?.speakHighlight('', position?.chapter ?? 0, true);
    setState('idle');
  };
  const start = () => {
    stop();
    const token = ++run.current;
    let chapterIndex = position?.chapter ?? 0;
    let sentenceIndex = 0;
    const sentencesFor = (index: number, paragraph = 0) =>
      chapters[index]?.paragraphs
        .slice(paragraph)
        .flatMap((t) =>
          Array.from(
            new Intl.Segmenter('ru', { granularity: 'sentence' }).segment(t),
            (s) => s.segment.trim(),
          ),
        )
        .filter(Boolean) ?? [];
    let sentences = sentencesFor(chapterIndex, position?.paragraph ?? 0);
    let firstParagraph = position?.paragraph ?? 0;
    let utteranceId = 0;
    const speak = async () => {
      if (token !== run.current) return;
      while (sentenceIndex >= sentences.length) {
        chapterIndex++;
        if (chapterIndex >= chapters.length) {
          stop();
          setMessage('Книга прочитана');
          return;
        }
        sentences = sentencesFor(chapterIndex);
        sentenceIndex = 0;
        firstParagraph = 0;
        await reader?.goTo(chapterIndex);
        if (token !== run.current) return;
      }
      const id = ++utteranceId;
      const text = sentences[sentenceIndex];
      const utterance = new SpeechSynthesisUtterance(text);
      const config = options.current;
      utterance.lang = 'ru-RU';
      utterance.rate = config.rate;
      utterance.voice =
        config.voices.find((v) => v.voiceURI === config.voice) ??
        config.voices[0] ??
        null;
      utterance.onstart = () => {
        if (token === run.current && id === utteranceId) {
          reader?.speakHighlight(
            text,
            chapterIndex,
            sentenceIndex === 0,
            firstParagraph,
          );
          music.duck(true);
          setState('playing');
        }
      };
      utterance.onend = () => {
        if (token === run.current && id === utteranceId) {
          sentenceIndex++;
          void speak();
        }
      };
      utterance.onerror = () => {
        if (token === run.current && id === utteranceId) {
          stop();
          setMessage(
            'Голос недоступен. Установите русский голос в настройках устройства.',
          );
        }
      };
      nextSentence.current = () => {
        utteranceId++;
        speechSynthesis.cancel();
        sentenceIndex++;
        void speak();
      };
      speechSynthesis.speak(utterance);
    };
    setMessage('');
    setState('playing');
    close();
    onStart();
    void speak().catch(() => {
      stop();
      setMessage('Не удалось открыть следующую главу.');
    });
  };
  const toggle = () => {
    if (state === 'paused') {
      speechSynthesis.resume();
      music.duck(true);
      setState('playing');
    } else {
      speechSynthesis.pause();
      music.duck(false);
      setState('paused');
    }
  };
  const controls = (
    <>
      <button
        className="icon-button primary"
        aria-label={
          state === 'paused' ? 'Продолжить чтение' : 'Приостановить чтение'
        }
        onClick={toggle}
      >
        {state === 'paused' ? (
          <Play aria-hidden="true" />
        ) : (
          <Pause aria-hidden="true" />
        )}
      </button>
      <button
        className="icon-button"
        aria-label="Остановить чтение"
        onClick={stop}
      >
        <Square aria-hidden="true" />
      </button>
      <button
        className="icon-button"
        aria-label="Следующее предложение"
        onClick={() => nextSentence.current()}
      >
        <SkipForward aria-hidden="true" />
      </button>
    </>
  );
  return (
    <>
      {state !== 'idle' && (
        <div
          className={`speech-bar ${chrome ? 'above-toolbar' : ''}`}
          role="region"
          aria-label="Чтение вслух — управление"
        >
          {controls}
          <button className="speech-options" onClick={reopen}>
            <Volume2 aria-hidden="true" />
            <span>{rate.toFixed(1)}×</span>
          </button>
          <span className="sr-only" role="status">
            {state === 'paused' ? 'Пауза' : 'Читаем вслух'}
          </span>
        </div>
      )}
      <Sheet title="Чтение вслух" open={open} close={close}>
        <div className="read-aloud">
          {!available ? (
            <p>Чтение вслух недоступно в этом браузере.</p>
          ) : (
            <>
              <p className="hint">
                От текущего абзаца до конца книги. Голоса предоставляет
                устройство; некоторые требуют интернет.
              </p>
              <button
                className="settings-row"
                aria-label="Русский голос"
                onClick={() => setPicker(true)}
              >
                <span>
                  {voices.find((v) => v.voiceURI === voice)?.name ??
                    'Голос устройства'}
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
              <label>
                Скорость · {rate.toFixed(1)}×
                <input
                  aria-label="Скорость"
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                />
              </label>
              {state === 'idle' ? (
                <button
                  className="primary"
                  onClick={start}
                  disabled={!chapters.length}
                >
                  <Play aria-hidden="true" />
                  Читать вслух
                </button>
              ) : (
                <div className="secondary-actions">{controls}</div>
              )}
              {message && <p role="status">{message}</p>}
            </>
          )}
        </div>
      </Sheet>
      {picker && (
        <Sheet title="Русский голос" close={() => setPicker(false)}>
          {[{ voiceURI: '', name: 'Голос устройства' }, ...voices].map((v) => (
            <button
              key={v.voiceURI}
              className="settings-row"
              aria-pressed={voice === v.voiceURI}
              onClick={() => {
                setVoice(v.voiceURI);
                setPicker(false);
              }}
            >
              {v.name}
            </button>
          ))}
        </Sheet>
      )}
    </>
  );
}
