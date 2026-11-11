import {
  distance,
  type Affect,
  type SchedulerParams,
  defaults,
} from './scheduler';
export interface AudioQuery {
  mood: Affect;
  tags: string[];
  instrumentalOnly: boolean;
  minDurationSec?: number;
  excludeTrackRefs?: string[];
  licenceFilter?: string[];
  limit: number;
}
export interface TrackMetadata {
  licence: string;
  instrumental: boolean;
  available: boolean;
  attribution?: string;
}
export interface TrackCandidate {
  trackRef: string;
  title: string;
  artist?: string;
  durationSec?: number;
  mood?: Affect;
  tags: string[];
  metadata: TrackMetadata;
}
export interface ResolvedTrack {
  trackRef: string;
  url?: string;
  mimeType?: string;
}
export interface AudioSource {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: {
    playbackMode: 'file' | 'stream' | 'embedded-player';
    canCrossfade: boolean;
    offlineCacheAllowed: boolean;
    backgroundPlaybackAllowed: boolean;
    requiresNetwork: boolean;
    requiresApiKey: boolean;
  };
  search(q: AudioQuery, signal?: AbortSignal): Promise<TrackCandidate[]>;
  resolve(trackRef: string, signal?: AbortSignal): Promise<ResolvedTrack>;
  getMetadata(trackRef: string): Promise<TrackMetadata>;
  reportPlayback?(trackRef: string, event: 'start' | 'complete' | 'skip'): void;
}
export class NullAudioSource implements AudioSource {
  readonly id = 'none';
  readonly displayName = 'Без музыки';
  readonly capabilities = {
    playbackMode: 'file' as const,
    canCrossfade: false,
    offlineCacheAllowed: false,
    backgroundPlaybackAllowed: false,
    requiresNetwork: false,
    requiresApiKey: false,
  };
  async search() {
    return [];
  }
  async resolve(): Promise<ResolvedTrack> {
    throw new Error('Audio playback is not configured');
  }
  async getMetadata(): Promise<TrackMetadata> {
    return { licence: 'none', instrumental: true, available: false };
  }
}
export function matchTracks(
  query: AudioQuery,
  candidates: TrackCandidate[],
  params: SchedulerParams = defaults,
) {
  return candidates
    .filter(
      (c) =>
        c.metadata.available &&
        (!query.instrumentalOnly || c.metadata.instrumental) &&
        (!query.minDurationSec ||
          (c.durationSec ?? 0) >= query.minDurationSec) &&
        !query.excludeTrackRefs?.includes(c.trackRef) &&
        (!query.licenceFilter ||
          query.licenceFilter.includes(c.metadata.licence)),
    )
    .map((c) => ({
      ...c,
      score:
        (c.mood ? 1 - distance(query.mood, c.mood, params) : 0) * 0.8 +
        (query.tags.length
          ? query.tags.filter((t) => c.tags.includes(t)).length /
            query.tags.length
          : 0) *
          0.2,
    }))
    .sort((a, b) => b.score - a.score || a.trackRef.localeCompare(b.trackRef))
    .slice(0, query.limit);
}
