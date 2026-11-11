import { z } from 'zod';
export interface Affect {
  valence: number;
  arousal: number;
  tension: number;
}
export const schedulerSchema = z
  .object({
    alpha: z.number().min(0.01).max(1).default(0.35),
    valenceWeight: z.number().min(0).max(1).default(0.35),
    arousalWeight: z.number().min(0).max(1).default(0.35),
    tensionWeight: z.number().min(0).max(1).default(0.3),
    high: z.number().min(0.01).max(1).default(0.42),
    low: z.number().min(0).max(1).default(0.25),
    minDwell: z.number().min(0).max(600).default(90),
    dramaticDwell: z.number().min(0).max(600).default(45),
    tensionJump: z.number().min(0).max(1).default(0.5),
    confirmParagraphs: z.number().int().min(1).max(10).default(2),
    confirmSeconds: z.number().min(0).max(120).default(15),
    skimScenes: z.number().int().min(1).max(20).default(3),
    skimWindow: z.number().min(1).max(120).default(30),
    stableSeconds: z.number().min(0).max(120).default(10),
    initialWpm: z.number().min(50).max(1000).default(250),
    wpmAlpha: z.number().min(0.01).max(1).default(0.15),
    idleFactor: z.number().min(1).max(10).default(3.5),
    skimFactor: z.number().min(0.01).max(1).default(0.2),
    lookAhead: z.number().min(0).max(300).default(45),
    chapterLookAhead: z.number().min(0).max(600).default(120),
    naturalEnding: z.number().min(0).max(120).default(30),
    crossfadeSeconds: z.number().min(0.5).max(15).default(5),
  })
  .refine((p) => p.high > p.low, {
    message: 'Верхний порог должен быть больше нижнего.',
  })
  .refine((p) => p.dramaticDwell <= p.minDwell, {
    message: 'Пауза резкого перехода не может превышать обычную.',
  })
  .refine((p) => p.valenceWeight + p.arousalWeight + p.tensionWeight > 0, {
    message: 'Сумма весов должна быть положительной.',
  });
export type SchedulerParams = z.infer<typeof schedulerSchema>;
export const defaults = schedulerSchema.parse({});
export function ema(previous: Affect, next: Affect, alpha: number): Affect {
  return {
    valence: alpha * next.valence + (1 - alpha) * previous.valence,
    arousal: alpha * next.arousal + (1 - alpha) * previous.arousal,
    tension: alpha * next.tension + (1 - alpha) * previous.tension,
  };
}
export function distance(a: Affect, b: Affect, p: SchedulerParams = defaults) {
  const total = p.valenceWeight + p.arousalWeight + p.tensionWeight;
  return Math.sqrt(
    (p.valenceWeight * ((a.valence - b.valence) / 2) ** 2 +
      p.arousalWeight * (a.arousal - b.arousal) ** 2 +
      p.tensionWeight * (a.tension - b.tension) ** 2) /
      total,
  );
}
export function estimateWpm(
  previous: number,
  wordsAdvanced: number,
  seconds: number,
  p: SchedulerParams = defaults,
) {
  if (wordsAdvanced <= 0 || seconds <= 0) return previous;
  const expected = (wordsAdvanced / previous) * 60;
  if (seconds > expected * p.idleFactor || seconds < expected * p.skimFactor)
    return previous;
  return (
    (1 - p.wpmAlpha) * previous + ((p.wpmAlpha * wordsAdvanced) / seconds) * 60
  );
}
export const eta = (wordsRemaining: number, wpm: number) =>
  wpm > 0 ? (Math.max(0, wordsRemaining) / wpm) * 60 : Infinity;
export const lookAhead = (
  remaining: number,
  wpm: number,
  p: SchedulerParams = defaults,
) => ({
  eta: eta(remaining, wpm),
  prepare: eta(remaining, wpm) <= p.lookAhead,
});
export const crossfadeGains = (progress: number) => {
  const u = Math.max(0, Math.min(1, progress));
  return { out: Math.cos((Math.PI / 2) * u), in: Math.sin((Math.PI / 2) * u) };
};
export interface SchedulerState {
  smooth: Affect;
  playing: Affect;
  lastSwitch: number;
  paragraph: number;
  scene: number;
  lastMovement: number;
  armedSince?: number;
  confirmCount: number;
  skimming: boolean;
  history: { at: number; scene: number }[];
}
export interface Sample {
  now: number;
  paragraph: number;
  scene: number;
  affect: Affect;
  jumped?: boolean;
  transition?: string;
  trackRemaining?: number;
  locked?: boolean;
}
export function initialState(sample: Sample): SchedulerState {
  return {
    smooth: sample.affect,
    playing: sample.affect,
    lastSwitch: sample.now,
    paragraph: sample.paragraph,
    scene: sample.scene,
    lastMovement: sample.now,
    confirmCount: 0,
    skimming: !!sample.jumped,
    history: [{ at: sample.now, scene: sample.scene }],
  };
}
export function schedule(
  previous: SchedulerState,
  sample: Sample,
  p: SchedulerParams = defaults,
): { state: SchedulerState; switch: boolean; reason: string } {
  const changed =
    sample.paragraph !== previous.paragraph || sample.scene !== previous.scene;
  const history = previous.history.filter(
    (h) => sample.now - h.at <= p.skimWindow,
  );
  if (sample.scene !== previous.scene)
    history.push({ at: sample.now, scene: sample.scene });
  const traversed = history.reduce(
    (sum, h, i) => (i ? sum + Math.max(0, h.scene - history[i - 1].scene) : 0),
    0,
  );
  let skimming =
    previous.skimming || !!sample.jumped || traversed > p.skimScenes;
  const lastMovement = changed ? sample.now : previous.lastMovement;
  if (skimming && sample.now - lastMovement >= p.stableSeconds)
    skimming = false;
  // Smooth once per actual reading movement, not timer ticks.
  const smooth = changed
    ? ema(previous.smooth, sample.affect, p.alpha)
    : previous.smooth;
  const d = distance(smooth, previous.playing, p);
  let armedSince = previous.armedSince;
  let confirmCount = previous.confirmCount;
  if (d < p.low) {
    armedSince = undefined;
    confirmCount = 0;
  } else if (d > p.high) {
    if (armedSince === undefined) armedSince = sample.now;
    if (changed) confirmCount++;
  }
  const state: SchedulerState = {
    ...previous,
    smooth,
    history,
    skimming,
    lastMovement,
    paragraph: sample.paragraph,
    scene: sample.scene,
    armedSince,
    confirmCount,
  };
  const result = (reason: string) => ({ state, switch: false, reason });
  if (sample.locked) return result('locked');
  if (skimming) return result('skimming');
  if (sample.transition === 'hold_previous') return result('hold');
  const dramatic =
    sample.transition === 'dramatic_cut' &&
    sample.affect.tension - previous.playing.tension > p.tensionJump;
  if (
    sample.now - previous.lastSwitch <
    (dramatic ? p.dramaticDwell : p.minDwell)
  )
    return result('dwell');
  if (
    sample.trackRemaining !== undefined &&
    sample.trackRemaining > 0 &&
    sample.trackRemaining <= p.naturalEnding
  )
    return result('ending');
  if (armedSince === undefined || d <= p.low) return result('hysteresis');
  if (
    confirmCount < p.confirmParagraphs &&
    sample.now - armedSince < p.confirmSeconds
  )
    return result('confirming');
  return {
    state: {
      ...state,
      playing: smooth,
      lastSwitch: sample.now,
      armedSince: undefined,
      confirmCount: 0,
    },
    switch: true,
    reason: 'mood-change',
  };
}
