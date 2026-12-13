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
export type TimelineDocument = {
  schemaVersion: number; timelineId: string; recordingId: string; sourceFileName: string;
  sourceDurationMs: number; sourceAnalysisRunId: string; revision: number;
  createdAtMs: number; updatedAtMs: number; status: string; language: string;
  steps: TimelineStep[];
  zoomSegments: TimelineZoom[];
  annotations: TimelineAnnotation[];
  captionGenerationVersion?: number;
};

export const TERMINAL_RENDER_STATES = ["completed", "failed", "cancelled", "interrupted", "missing"];

export function friendlyError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "Something went wrong. Please try again.";
}
