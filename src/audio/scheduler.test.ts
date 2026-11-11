import { expect, test } from 'vitest';
import {
  defaults,
  distance,
  ema,
  estimateWpm,
  eta,
  lookAhead,
  crossfadeGains,
  initialState,
  schedule,
  schedulerSchema,
  type Sample,
} from './scheduler';
import { matchTracks, NullAudioSource, type TrackCandidate } from './source';
const calm = { valence: 0, arousal: 0, tension: 0 },
  intense = { valence: -1, arousal: 1, tension: 1 };
const sample = (
  now: number,
  paragraph: number,
  extra: Partial<Sample> = {},
): Sample => ({ now, paragraph, scene: 0, affect: intense, ...extra });
const start = () => initialState(sample(0, 0, { affect: calm }));
const instant = { ...defaults, alpha: 1 };
test('EMA applies each affect dimension and distance normalizes valence', () => {
  expect(ema(calm, intense, 0.35)).toEqual({
    valence: -0.35,
    arousal: 0.35,
    tension: 0.35,
  });
  expect(distance(calm, calm)).toBe(0);
  expect(
    distance(
      { valence: 1, arousal: 1, tension: 1 },
      { valence: -1, arousal: 0, tension: 0 },
    ),
  ).toBe(1);
});
test('minimum dwell lasts 90 seconds even after two paragraph confirmations', () => {
  let s = schedule(start(), sample(40, 1), instant).state;
  expect(schedule(s, sample(89, 2), instant).reason).toBe('dwell');
  s = schedule(s, sample(89, 2), instant).state;
  expect(schedule(s, sample(90, 2), instant).switch).toBe(true);
});
test('two distinct paragraphs confirm; repeated timer samples do not count', () => {
  const first = schedule(start(), sample(100, 1), instant);
  expect(first.reason).toBe('confirming');
  expect(schedule(first.state, sample(101, 1), instant).switch).toBe(false);
  expect(schedule(first.state, sample(102, 2), instant).switch).toBe(true);
});
test('15 seconds confirms a stable high-distance state without more movement', () => {
  const s = schedule(start(), sample(100, 1), instant).state;
  expect(schedule(s, sample(114, 1), instant).switch).toBe(false);
  expect(schedule(s, sample(115, 1), instant).switch).toBe(true);
});
test('Schmitt state survives middle band but resets below low threshold', () => {
  const s = schedule(start(), sample(100, 1), instant).state;
  const middle = { valence: 0, arousal: 0.4, tension: 0.4 };
  const mid = schedule(s, sample(102, 2, { affect: middle }), instant);
  expect(mid.state.armedSince).toBe(100);
  expect(
    schedule(mid.state, sample(103, 3, { affect: calm }), instant).state
      .armedSince,
  ).toBeUndefined();
});
test('dramatic cut uses 45 seconds only with a large positive tension jump', () => {
  const s = schedule(start(), sample(10, 1), instant).state;
  expect(
    schedule(s, sample(44, 2, { transition: 'dramatic_cut' }), instant).switch,
  ).toBe(false);
  expect(
    schedule(s, sample(45, 2, { transition: 'dramatic_cut' }), instant).switch,
  ).toBe(true);
  expect(
    schedule(s, sample(45, 2, { transition: 'gradual_crossfade' }), instant)
      .switch,
  ).toBe(false);
});
test('TOC jumps enter skim mode and wait 10 seconds after last movement', () => {
  const s = schedule(start(), sample(100, 10, { jumped: true }), instant).state;
  expect(s.skimming).toBe(true);
  const moved = schedule(s, sample(105, 11), instant).state;
  expect(schedule(moved, sample(114, 11), instant).reason).toBe('skimming');
  expect(schedule(moved, sample(115, 11), instant).state.skimming).toBe(false);
});
test('rapid movement across more than 3 scenes detects skimming', () => {
  const s = schedule(start(), sample(10, 1, { scene: 1 }), instant).state;
  expect(schedule(s, sample(20, 2, { scene: 4 }), instant).state.skimming).toBe(
    true,
  );
  expect(schedule(s, sample(60, 2, { scene: 4 }), instant).state.skimming).toBe(
    false,
  );
});
test('natural endings, hold hint and user lock suppress transitions', () => {
  const s = schedule(start(), sample(100, 1), instant).state;
  expect(
    schedule(s, sample(120, 2, { trackRemaining: 20 }), instant).reason,
  ).toBe('ending');
  expect(
    schedule(s, sample(120, 2, { transition: 'hold_previous' }), instant)
      .reason,
  ).toBe('hold');
  expect(schedule(s, sample(120, 2, { locked: true }), instant).reason).toBe(
    'locked',
  );
  expect(
    schedule(s, sample(120, 2, { trackRemaining: 0 }), instant).switch,
  ).toBe(true);
});
test('a switch resets hysteresis and dwell clock', () => {
  const s = schedule(start(), sample(100, 1), instant).state;
  const r = schedule(s, sample(120, 2), instant);
  expect(r.state.lastSwitch).toBe(120);
  expect(r.state.confirmCount).toBe(0);
  expect(r.state.armedSince).toBeUndefined();
  expect(r.state.playing).toEqual(intense);
});
test('WPM EWMA ignores idle, skim, backward movement and zero time', () => {
  expect(estimateWpm(250, 100, 20)).toBe(257.5);
  expect(estimateWpm(250, 100, 100)).toBe(250);
  expect(estimateWpm(250, 100, 1)).toBe(250);
  expect(estimateWpm(250, -1, 10)).toBe(250);
  expect(estimateWpm(250, 100, 0)).toBe(250);
});
test('lookahead computes ETA and 45 second preparation threshold', () => {
  expect(eta(250, 250)).toBe(60);
  expect(eta(-5, 250)).toBe(0);
  expect(eta(10, 0)).toBe(Infinity);
  expect(lookAhead(187.5, 250).prepare).toBe(true);
  expect(lookAhead(188, 250).prepare).toBe(false);
});
test('equal-power gain curves preserve energy including endpoints', () => {
  for (const u of [0, 0.1, 0.5, 0.9, 1]) {
    const g = crossfadeGains(u);
    expect(g.in ** 2 + g.out ** 2).toBeCloseTo(1);
  }
  expect(crossfadeGains(-1).out).toBe(1);
  expect(crossfadeGains(2).in).toBe(1);
});
test('settings reject invalid thresholds, weights and dwell', () => {
  expect(schedulerSchema.safeParse({ ...defaults, low: 0.9 }).success).toBe(
    false,
  );
  expect(
    schedulerSchema.safeParse({
      ...defaults,
      valenceWeight: 0,
      arousalWeight: 0,
      tensionWeight: 0,
    }).success,
  ).toBe(false);
  expect(
    schedulerSchema.safeParse({ ...defaults, dramaticDwell: 100 }).success,
  ).toBe(false);
});
test('matcher enforces availability, instrumental, duration, licence and exclusions then ranks mood', () => {
  const track = (
    trackRef: string,
    changes: Partial<TrackCandidate> = {},
  ): TrackCandidate => ({
    trackRef,
    title: 'test',
    mood: calm,
    tags: ['forest'],
    durationSec: 180,
    metadata: { licence: 'CC0', available: true, instrumental: true },
    ...changes,
  });
  const q = {
    mood: calm,
    tags: ['forest'],
    instrumentalOnly: true,
    minDurationSec: 90,
    licenceFilter: ['CC0'],
    excludeTrackRefs: ['ban'],
    limit: 2,
  };
  expect(
    matchTracks(q, [
      track('best'),
      track('other', { mood: intense }),
      track('ban'),
      track('short', { durationSec: 30 }),
      track('vocals', {
        metadata: { licence: 'CC0', available: true, instrumental: false },
      }),
      track('missing', {
        metadata: { licence: 'CC0', available: false, instrumental: true },
      }),
      track('licence', {
        metadata: { licence: 'unknown', available: true, instrumental: true },
      }),
    ]).map((t) => t.trackRef),
  ).toEqual(['best', 'other']);
});
test('NullAudioSource never offers or resolves playable music', async () => {
  const source = new NullAudioSource();
  expect(await source.search()).toEqual([]);
  expect((await source.getMetadata()).available).toBe(false);
  await expect(source.resolve()).rejects.toThrow('not configured');
});
