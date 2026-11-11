import type { Affect } from './scheduler';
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
