import type {
  AudioTrackInfo,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";

export interface StructuralProbeResult {
  container: string;
  durationMs: number | null;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo[];
  subtitles: SubtitleTrackInfo[];
}
