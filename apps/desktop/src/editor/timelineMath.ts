// Pure timeline logic shared by the preview, the timeline and the inspector.
// The zoom and caption math mirrors src-tauri/src/render.rs so the preview matches the export.

import type { TimelineAnnotation, TimelineDocument, TimelineStep, TimelineZoom } from "../types";

export type SegmentKind = "step" | "zoom" | "caption";
/** The timeline can select text/effect blocks and, separately, video-track items. */
export type Selection = { kind: SegmentKind | "video"; id: string } | null;
export type Segment = { id: string; startMs: number; endMs: number };
export type DragMode = "move" | "start" | "end";

/** Shortest segment the editor will produce. */
export const MIN_SEGMENT_MS = 100;
export const MIN_PX_PER_SECOND = 2;
export const MAX_PX_PER_SECOND = 400;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Same rule as render.rs::active_zoom_segments. */
export function isActiveZoom(zoom: TimelineZoom): boolean {
  return (zoom.origin === "manual" && zoom.approvalStatus !== "rejected")
    || (zoom.origin === "ai" && zoom.approvalStatus === "accepted");
}

export type ZoomView = { scale: number; x: number; y: number; zoomId: string | null };

/**
 * Visible window at `timeMs`, as fractions of the frame: top-left (x, y) and scale.
 * Mirrors render.rs::zoompan_expressions (frame-quantized, transition ramps, clamped pan).
 */
export function zoomViewAt(timeMs: number, zooms: TimelineZoom[], frameRate = 30): ZoomView {
  const fps = frameRate > 0 ? frameRate : 30;
  const frame = Math.floor((timeMs * fps) / 1000 + 1e-6);
  const active = zooms.filter(isActiveZoom).sort((a, b) => a.startMs - b.startMs);
  for (const zoom of active) {
    const startFrame = Math.round((zoom.startMs * fps) / 1000);
    const endFrame = Math.round((zoom.endMs * fps) / 1000);
    if (startFrame >= endFrame || frame < startFrame || frame > endFrame) continue;
    const transition = Math.min(Math.round((zoom.transitionDurationMs * fps) / 1000), Math.floor((endFrame - startFrame) / 2));
    let scale = zoom.targetScale;
    if (transition > 0) {
      const rampIn = Math.max((frame - startFrame) / transition, 0);
      const rampOut = Math.min(Math.max((endFrame - frame) / transition, 0), 1);
      scale = 1 + (zoom.targetScale - 1) * Math.min(rampIn, rampOut);
    }
    const cx = zoom.x + zoom.width / 2;
    const cy = zoom.y + zoom.height / 2;
    const x = Math.max(0, Math.min(1 - 1 / scale, cx - 1 / (2 * scale)));
    const y = Math.max(0, Math.min(1 - 1 / scale, cy - 1 / (2 * scale)));
    return { scale, x, y, zoomId: zoom.id };
  }
  return { scale: 1, x: 0, y: 0, zoomId: null };
}

/** Captions visible at `timeMs` (ASS shows [start, end)). */
export function captionsAt(timeMs: number, annotations: TimelineAnnotation[]): TimelineAnnotation[] {
  return annotations.filter((annotation) => timeMs >= annotation.startMs && timeMs < annotation.endMs);
}

export function stepAt(timeMs: number, steps: TimelineStep[]): TimelineStep | null {
  return steps.find((step) => timeMs >= step.startMs && timeMs < step.endMs) ?? null;
}

/** Segments that a segment may not overlap: other steps; other active zooms for an active zoom. */
export function blockersFor(timeline: TimelineDocument, kind: SegmentKind, id: string): Segment[] {
  if (kind === "step") return timeline.steps.filter((step) => step.id !== id);
  if (kind === "zoom") {
    const zoom = timeline.zoomSegments.find((item) => item.id === id);
    if (!zoom || !isActiveZoom(zoom)) return [];
    return timeline.zoomSegments.filter((item) => item.id !== id && isActiveZoom(item));
  }
  return [];
}

/** The free range around `segment` given segments it may not overlap. */
export function freeRange(segment: Segment, blockers: Segment[], durationMs: number): { min: number; max: number } {
  let min = 0;
  let max = durationMs;
  for (const other of blockers) {
    if (other.endMs <= segment.startMs) min = Math.max(min, other.endMs);
    else if (other.startMs >= segment.endMs) max = Math.min(max, other.startMs);
  }
  return { min, max };
}

/** Apply a drag of `deltaMs` to `original`, staying inside `range` and above the minimum length. */
export function dragSegment(original: Segment, mode: DragMode, deltaMs: number, range: { min: number; max: number }): { startMs: number; endMs: number } {
  const length = original.endMs - original.startMs;
  if (mode === "move") {
    const startMs = Math.round(clamp(original.startMs + deltaMs, range.min, Math.max(range.min, range.max - length)));
    return { startMs, endMs: startMs + length };
  }
  if (mode === "start") {
    const startMs = Math.round(clamp(original.startMs + deltaMs, range.min, original.endMs - MIN_SEGMENT_MS));
    return { startMs, endMs: original.endMs };
  }
  const endMs = Math.round(clamp(original.endMs + deltaMs, original.startMs + MIN_SEGMENT_MS, range.max));
  return { startMs: original.startMs, endMs };
}

/** A free gap starting at `atMs` of up to `preferredMs`, or null when `atMs` is inside a blocker. */
export function gapAt(atMs: number, blockers: Segment[], durationMs: number, preferredMs: number): Segment | null {
  if (blockers.some((other) => atMs >= other.startMs && atMs < other.endMs)) return null;
  const next = blockers.filter((other) => other.startMs >= atMs).reduce((min, other) => Math.min(min, other.startMs), durationMs);
  const endMs = Math.min(next, atMs + preferredMs, durationMs);
  if (endMs - atMs < MIN_SEGMENT_MS) return null;
  return { id: "", startMs: Math.round(atMs), endMs: Math.round(endMs) };
}

/**
 * Insert a manual step at `atMs`. Inside an existing step the step is split at the playhead;
 * in a gap, a new step fills up to 3 s of it. Returns null when there is no room.
 */
export function insertStepAt(steps: TimelineStep[], atMs: number, durationMs: number, id: string): TimelineStep[] | null {
  const base: Omit<TimelineStep, "startMs" | "endMs"> = {
    id, title: "New step", description: "Describe what the viewer should do.",
    origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null,
  };
  const at = Math.round(atMs);
  const containing = steps.find((step) => at >= step.startMs && at < step.endMs);
  let next: TimelineStep[];
  if (containing) {
    if (at - containing.startMs < MIN_SEGMENT_MS || containing.endMs - at < MIN_SEGMENT_MS) return null;
    next = steps.flatMap((step) => step.id === containing.id
      ? [{ ...step, endMs: at }, { ...base, startMs: at, endMs: containing.endMs }]
      : [step]);
  } else {
    const gap = gapAt(at, steps, durationMs, 3000);
    if (!gap) return null;
    next = [...steps, { ...base, startMs: gap.startMs, endMs: gap.endMs }];
  }
  return next.sort((a, b) => a.startMs - b.startMs);
}

/** Move a zoom's focus point (centre) while keeping its region size inside the frame. */
export function moveZoomFocus(zoom: TimelineZoom, centerX: number, centerY: number): Pick<TimelineZoom, "x" | "y"> {
  const cx = clamp(centerX, zoom.width / 2, 1 - zoom.width / 2);
  const cy = clamp(centerY, zoom.height / 2, 1 - zoom.height / 2);
  return { x: round4(cx - zoom.width / 2), y: round4(cy - zoom.height / 2) };
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** "01:05.3" or "1:02:05.3". */
export function formatTimecode(ms: number): string {
  const safe = Math.max(0, ms);
  const tenths = Math.floor(safe / 100) % 10;
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mmss = String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0") + "." + tenths;
  return hours > 0 ? hours + ":" + mmss : mmss;
}

const TICK_STEPS_S = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

/** Ruler tick spacing in seconds, so labelled ticks are at least `minPx` apart. */
export function tickIntervalSeconds(pxPerSecond: number, minPx = 72): number {
  return TICK_STEPS_S.find((step) => step * pxPerSecond >= minPx) ?? TICK_STEPS_S[TICK_STEPS_S.length - 1];
}

export function fitPxPerSecond(widthPx: number, durationMs: number): number {
  if (widthPx <= 0 || durationMs <= 0) return 40;
  return clamp(widthPx / (durationMs / 1000), MIN_PX_PER_SECOND, MAX_PX_PER_SECOND);
}
