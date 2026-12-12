declare module "libass-wasm/dist/js/subtitles-octopus.js" {
  export interface SubtitlesOctopusOptions {
    video?: HTMLVideoElement;
    canvas?: HTMLCanvasElement;
    subContent?: string;
    subUrl?: string;
    workerUrl?: string;
    legacyWorkerUrl?: string;
    fallbackFont?: string;
    fonts?: string[];
    availableFonts?: Record<string, string>;
    timeOffset?: number;
    debug?: boolean;
    targetFps?: number;
    renderMode?: "wasm-blend" | "lossy" | "js-blend" | string;
    prescaleFactor?: number;
    prescaleHeightLimit?: number;
    maxRenderHeight?: number;
    lazyFileLoading?: boolean;
    onReady?: () => void;
    onError?: (error: unknown) => void;
  }

  export interface SubtitlesOctopusInstance {
    canvas: HTMLCanvasElement;
    canvasParent: HTMLDivElement;
    video: HTMLVideoElement | null;
    pixelRatio: number;
    timeOffset: number;
    resize(width?: number, height?: number, top?: number, left?: number): void;
    setTrack(content: string): void;
    freeTrack(): void;
    setCurrentTime(currentTime: number): void;
    setIsPaused(isPaused: boolean, currentTime?: number): void;
    dispose(): void;
  }

  const SubtitlesOctopus: new (
    options: SubtitlesOctopusOptions,
  ) => SubtitlesOctopusInstance;

  export default SubtitlesOctopus;
}
