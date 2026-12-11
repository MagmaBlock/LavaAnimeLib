export const VIDEO_EXTENSIONS = [
  "mkv",
  "mp4",
  "m4v",
  "avi",
  "webm",
  "mov",
  "ts",
  "m2ts",
  "rmvb",
  "flv",
  "wmv",
] as const;

const VIDEO_EXTENSION_SET = new Set<string>(VIDEO_EXTENSIONS);

export function isVideoFileName(name: string): boolean {
  const match = /\.([a-z0-9]{2,5})$/i.exec(name.trim());
  return !!match && VIDEO_EXTENSION_SET.has(match[1].toLowerCase());
}
