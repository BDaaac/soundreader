import type { Scene } from '../analysis/schema';
import {
  schedule,
  initialState,
  type SchedulerState,
  type SchedulerParams,
  defaults,
} from '../audio/scheduler';
import { playbackDefaults, type PlaybackSettings } from './engine';
export function musicTransition(
  previous: Scene | undefined,
  next: Scene,
  chapterChanged: boolean,
  chapterWords: number,
  state: SchedulerState | undefined,
  paragraph: number,
  now: number,
  p: PlaybackSettings = playbackDefaults,
  s: SchedulerParams = defaults,
  navigation: { jumped?: boolean; sceneIndex?: number } = {},
) {
  const sample = {
    now,
    paragraph,
    scene: navigation.sceneIndex ?? 0,
    jumped: navigation.jumped,
    affect: next.affect,
    transition: next.transition_in.type,
  };
  const result = schedule(state ?? initialState(sample), sample, s);
  const changed =
    !previous || previous.scene_id !== next.scene_id || chapterChanged;
  const urgent =
    changed &&
    (next.cue === 'battle' ||
      next.transition_in.type === 'dramatic_cut' ||
      (!!previous &&
        next.affect.tension - previous.affect.tension > s.tensionJump));
  const change =
    !previous ||
    urgent ||
    (!result.state.skimming &&
      ((chapterChanged &&
        !!previous &&
        (previous.cue !== next.cue ||
          previous.setting !== next.setting ||
          previous.intensity !== next.intensity ||
          Math.abs(previous.affect.valence - next.affect.valence) +
            Math.abs(previous.affect.arousal - next.affect.arousal) +
            Math.abs(previous.affect.tension - next.affect.tension) >
            s.low)) ||
        (chapterWords >= p.longChapterWords && result.switch)));
  return {
    switch: change,
    seconds: urgent ? p.urgentFade : p.calmFade,
    state: change
      ? { ...result.state, playing: next.affect, lastSwitch: now }
      : result.state,
    reason: urgent
      ? 'urgent'
      : chapterChanged
        ? 'chapter'
        : change
          ? 'hysteresis'
          : 'wait-chapter',
  };
}
