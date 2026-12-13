// Shapes returned by the native (Rust) commands. Keep in sync with src-tauri/src/*.rs.

export type AppInfo = {
  name: string; version: string; runtime: string;
  commit?: string; branch?: string; buildProfile?: "development" | "release"; executable?: string | null;
};
export type Project = {
  id: string; name: string; createdAt: string; updatedAt: string; recordingsCount: number;
  /** The project's folder on disk. */
  location?: string;
  /** False when the folder is missing, e.g. on a disconnected drive. */
  available?: boolean;
};
export type ProjectFolderUsage = { path: string; projectCount: number; available: boolean };
export type StorageLocation = {
  path: string; pathAvailable: boolean; defaultPath: string; projectFolders: ProjectFolderUsage[];
};
export type Recording = {
  id: string; fileName: string; createdAt: string; durationSeconds: number;
  captureBackend?: string; captureSourceType?: string; captureSourceName?: string; hasTimeline: boolean;
};
export type RecordingMedia = {
  recordingId: string; path: string; width: number; height: number;
  durationMs: number; frameRate: number; hasAudio: boolean;
};
export type FilmstripFrame = { timeMs: number; path: string };
export type RenderStatus = {
  runId: string; recordingId: string; timelineId: string; timelineRevision: number; status: string;
  progress: number; outputFileName: string; outputPath: string | null; outputSizeBytes: number;
  durationSeconds: number; errorCode: string | null; rendererVersion: string;
  hasAudio: boolean; annotationCount: number; activeZoomCount: number;
  /** Output dimensions recorded by Rust (0 for exports made before they were stored). */
  width: number; height: number;
};
export type TimelineStep = {
  id: string; title: string; description: string; startMs: number; endMs: number;
  origin: "ai" | "manual"; evidenceFrameIds: string[]; confidence: number | null; evidenceKind: string | null;
};
export type TimelineZoom = {
  id: string; startMs: number; endMs: number; x: number; y: number; width: number; height: number;
  targetScale: number; rationale: string; evidenceFrameIds: string[]; origin: string;
  approvalStatus: "pending" | "accepted" | "rejected"; transitionDurationMs: number;
};
export type TimelineAnnotation = {
  id: string; text: string; language: "ar" | "en" | "mixed"; startMs: number; endMs: number;
  x: number; y: number; maxWidth: number; fontSize: number; foreground: string; background: string;
  alignment: "left" | "center" | "right"; direction: "rtl" | "ltr" | "auto"; origin: "ai" | "manual";
};
/**
 * One item on the non-destructive video track, in edited order. Clips reference
 * source frames; gaps are black/silence that the user deliberately left behind.
 * Frame indices are authoritative so cuts stay exact at any frame rate.
 */
export type VideoClip = { kind: "clip"; id: string; sourceInFrame: number; sourceOutFrame: number };
export type VideoGap = { kind: "gap"; id: string; durationFrames: number };
export type VideoTrackItem = VideoClip | VideoGap;
export type TimelineDocument = {
  schemaVersion: number; timelineId: string; recordingId: string; sourceFileName: string;
  sourceDurationMs: number; sourceAnalysisRunId: string; revision: number;
  createdAtMs: number; updatedAtMs: number; status: string; language: string;
  steps: TimelineStep[];
  zoomSegments: TimelineZoom[];
  annotations: TimelineAnnotation[];
  captionGenerationVersion?: number;
  /** Source frame rate as an exact fraction, e.g. 30/1 or 30000/1001. */
  frameRateNum: number; frameRateDen: number;
  /** Ordered, contiguous edited track: clips in source frame ranges plus explicit gaps. */
  videoTrack: VideoTrackItem[];
};

export const TERMINAL_RENDER_STATES = ["completed", "failed", "cancelled", "interrupted", "missing"];

export function friendlyError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "Something went wrong. Please try again.";
}
