// Non-destructive video track: source-frame clips plus explicit gaps.
//
// Source time and edited time are deliberately separate:
//   * source frames index the immutable recording (0..sourceFrameCount).
//   * edited frames index the concatenated programme that preview and FFmpeg render.
// Clips map a source range into a position on the edited track. Gaps have no source.
// Every edit is expressed as a new item list, so the original recording is never touched.

import type {
  TimelineAnnotation, TimelineDocument, TimelineStep, TimelineZoom, VideoClip, VideoGap, VideoTrackItem,
} from "../types";
import { MIN_SEGMENT_MS, clamp, isActiveZoom } from "./timelineMath";

export type TrackWindow = {
  item: VideoTrackItem;
  index: number;
  /** Edited-timeline frame at which this item starts (inclusive). */
  startFrame: number;
  /** Edited-timeline frame at which this item ends (exclusive). */
  endFrame: number;
  durationFrames: number;
};

/** A clip needs at least one frame; gaps can be one frame long. */
export const MIN_ITEM_FRAMES = 1;

export function frameRateOf(timeline: Pick<TimelineDocument, "frameRateNum" | "frameRateDen">): number {
  const num = Number(timeline.frameRateNum);
  const den = Number(timeline.frameRateDen);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return 30;
  return num / den;
}

/** Exact rational conversion: ms = frame * 1000 * den / num, rounded once. */
export function frameToMs(frame: number, num: number, den: number): number {
  if (!(num > 0) || !(den > 0) || !Number.isFinite(frame)) return 0;
  return Math.round((frame * 1000 * den) / num);
}

export function msToFrame(ms: number, num: number, den: number): number {
  if (!(num > 0) || !(den > 0) || !Number.isFinite(ms)) return 0;
  return Math.max(0, Math.round((ms * num) / (1000 * den)));
}

/**
 * Number of source frames covered by the recording. Rounded up so the initial
 * full clip never loses the final partial frame; ffmpeg simply stops at the last
 * decoded frame when the ceiling is one frame past the end.
 */
export function sourceFrameCount(timeline: Pick<TimelineDocument, "sourceDurationMs" | "frameRateNum" | "frameRateDen">): number {
  const num = timeline.frameRateNum;
  const den = timeline.frameRateDen;
  if (!(num > 0) || !(den > 0)) return 1;
  return Math.max(1, Math.ceil((timeline.sourceDurationMs * num) / (1000 * den)));
}

export function itemFrames(item: VideoTrackItem): number {
  return item.kind === "clip"
    ? Math.max(0, item.sourceOutFrame - item.sourceInFrame)
    : Math.max(0, item.durationFrames);
}

/** Cumulative edited positions for every item, computed from inclusive frame counts. */
export function trackWindows(timeline: Pick<TimelineDocument, "videoTrack">): TrackWindow[] {
  const windows: TrackWindow[] = [];
  let cursor = 0;
  timeline.videoTrack.forEach((item, index) => {
    const durationFrames = itemFrames(item);
    windows.push({ item, index, startFrame: cursor, endFrame: cursor + durationFrames, durationFrames });
    cursor += durationFrames;
  });
  return windows;
}

export function editedFrameCount(timeline: Pick<TimelineDocument, "videoTrack">): number {
  return timeline.videoTrack.reduce((total, item) => total + itemFrames(item), 0);
}

/** Duration of the edited programme (sum of clips and gaps), in milliseconds. */
export function editedDurationMs(timeline: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">): number {
  return frameToMs(editedFrameCount(timeline), timeline.frameRateNum, timeline.frameRateDen);
}

/** The item that occupies `frame` in edited time. End frames are exclusive. */
export function windowAtFrame(windows: TrackWindow[], frame: number): TrackWindow | null {
  for (const window of windows) {
    if (frame >= window.startFrame && frame < window.endFrame) return window;
  }
  return null;
}

export type SourcePosition = { sourceFrame: number; window: TrackWindow };
export type EditedPosition = { frame: number; window: TrackWindow };

/** Edited frame -> source frame. Returns null over a gap or past the end. */
export function editedFrameToSource(
  timeline: Pick<TimelineDocument, "videoTrack">,
  frame: number,
): SourcePosition | null {
  const window = windowAtFrame(trackWindows(timeline), frame);
  if (!window || window.item.kind !== "clip") return null;
  return { sourceFrame: window.item.sourceInFrame + (frame - window.startFrame), window };
}

/** Source frame -> first edited frame that shows it. Returns null when the footage was removed. */
export function sourceFrameToEdited(
  timeline: Pick<TimelineDocument, "videoTrack">,
  sourceFrame: number,
): EditedPosition | null {
  for (const window of trackWindows(timeline)) {
    if (window.item.kind !== "clip") continue;
    if (sourceFrame >= window.item.sourceInFrame && sourceFrame < window.item.sourceOutFrame) {
      return { frame: window.startFrame + (sourceFrame - window.item.sourceInFrame), window };
    }
  }
  return null;
}

export function editedMsToSourceMs(
  timeline: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">,
  ms: number,
): number | null {
  const frame = msToFrame(ms, timeline.frameRateNum, timeline.frameRateDen);
  const position = editedFrameToSource(timeline, frame);
  if (position) return frameToMs(position.sourceFrame, timeline.frameRateNum, timeline.frameRateDen);
  // Seeking to the very end of the programme (e.g. the End key) lands exactly
  // on the exclusive end frame. If the programme ends on a clip, that is the
  // clip's source-out instant; if it ends in a gap, it stays a gap.
  const windows = trackWindows(timeline);
  const last = windows[windows.length - 1];
  if (frame >= editedFrameCount(timeline) && last?.item.kind === "clip") {
    return frameToMs(last.item.sourceOutFrame, timeline.frameRateNum, timeline.frameRateDen);
  }
  return null;
}

export function sourceMsToEditedMs(
  timeline: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">,
  ms: number,
): number | null {
  const position = sourceFrameToEdited(timeline, msToFrame(ms, timeline.frameRateNum, timeline.frameRateDen));
  return position ? frameToMs(position.frame, timeline.frameRateNum, timeline.frameRateDen) : null;
}

export function segmentIdTaken(items: VideoTrackItem[], id: string): boolean {
  return items.some((item) => item.id === id);
}

function uniqueId(items: VideoTrackItem[], base: string): string {
  if (!segmentIdTaken(items, base)) return base;
  let counter = 2;
  while (segmentIdTaken(items, `${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
}

/**
 * Split the clip under the playhead at the exact source frame. The edited length
 * does not change, so captions and zooms keep their positions. Returns null when
 * the playhead is in a gap or exactly on a clip boundary.
 */
export function splitVideoAt(
  timeline: Pick<TimelineDocument, "videoTrack">,
  editedMs: number,
  num: number,
  den: number,
): { items: VideoTrackItem[]; leftId: string; rightId: string } | null {
  const windows = trackWindows(timeline);
  const frame = msToFrame(editedMs, num, den);
  const window = windowAtFrame(windows, frame);
  if (!window || window.item.kind !== "clip") return null;
  const offset = frame - window.startFrame;
  if (offset < MIN_ITEM_FRAMES || window.durationFrames - offset < MIN_ITEM_FRAMES) return null;
  const clip = window.item;
  const splitSourceFrame = clip.sourceInFrame + offset;
  if (splitSourceFrame <= clip.sourceInFrame || splitSourceFrame >= clip.sourceOutFrame) return null;
  const rightId = uniqueId(timeline.videoTrack, `${clip.id}-b`);
  const left: VideoClip = { ...clip, sourceOutFrame: splitSourceFrame };
  const right: VideoClip = { ...clip, id: rightId, sourceInFrame: splitSourceFrame };
  const items = timeline.videoTrack.flatMap((item) => item.id === clip.id ? [left, right] : [item]);
  return { items, leftId: left.id, rightId };
}

/**
 * Move one edge of a clip to an absolute source frame (frame-snapped by the caller).
 * For a gap, `targetFrame` is the requested duration in frames instead.
 */
export function trimVideoItem(
  timeline: Pick<TimelineDocument, "videoTrack" | "sourceDurationMs" | "frameRateNum" | "frameRateDen">,
  id: string,
  edge: "start" | "end",
  targetFrame: number,
): VideoTrackItem[] | null {
  const maxSource = sourceFrameCount(timeline);
  let changed = false;
  const items = timeline.videoTrack.map((item): VideoTrackItem => {
    if (item.id !== id) return item;
    changed = true;
    if (item.kind === "gap") {
      return { ...item, durationFrames: clamp(Math.round(targetFrame), MIN_ITEM_FRAMES, Math.max(MIN_ITEM_FRAMES, maxSource * 10)) };
    }
    if (edge === "start") {
      const sourceInFrame = clamp(Math.round(targetFrame), 0, item.sourceOutFrame - MIN_ITEM_FRAMES);
      return { ...item, sourceInFrame };
    }
    const sourceOutFrame = clamp(Math.round(targetFrame), item.sourceInFrame + MIN_ITEM_FRAMES, maxSource);
    return { ...item, sourceOutFrame };
  });
  return changed ? items : null;
}

function collapseAdjacentGaps(items: VideoTrackItem[]): VideoTrackItem[] {
  const result: VideoTrackItem[] = [];
  for (const item of items) {
    const previous = result[result.length - 1];
    if (item.kind === "gap" && previous?.kind === "gap") {
      result[result.length - 1] = { ...previous, durationFrames: previous.durationFrames + item.durationFrames };
    } else if (itemFrames(item) > 0) {
      result.push(item);
    }
  }
  return result;
}

/**
 * Delete a clip or gap.
 *  * ripple = true  -> remove it and close the hole, shifting later footage left.
 *  * ripple = false -> replace a clip with a matching black/silent gap.
 * The last remaining clip cannot be removed; there would be no video left.
 */
export function deleteVideoItem(
  timeline: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">,
  id: string,
  ripple: boolean,
): VideoTrackItem[] | null {
  const target = timeline.videoTrack.find((item) => item.id === id);
  if (!target) return null;
  let items: VideoTrackItem[];
  if (ripple || target.kind === "gap") {
    items = timeline.videoTrack.filter((item) => item.id !== id);
  } else {
    const gapId = uniqueId(timeline.videoTrack, `${target.id}-gap`);
    const gap: VideoGap = { kind: "gap", id: gapId, durationFrames: itemFrames(target) };
    items = timeline.videoTrack.map((item) => item.id === id ? gap : item);
  }
  items = collapseAdjacentGaps(items);
  return items.some((item) => item.kind === "clip") ? items : null;
}

/** Close every gap, keeping clip order. Used by "Remove all gaps". */
export function removeAllGaps(timeline: Pick<TimelineDocument, "videoTrack">): VideoTrackItem[] | null {
  const items = timeline.videoTrack.filter((item) => item.kind === "clip");
  return items.length ? items : null;
}

type RemappedRange = { startMs: number; endMs: number };
type SurvivingPiece = {
  startFrame: number; endFrame: number;
  sourceStart: number; sourceEnd: number;
  lastWindowIndex: number;
};

/**
 * Remap an element from one edited track to another.
 *
 * The element is first converted to the source interval it describes. The new
 * track is then searched for the surviving pieces of that interval. Pieces are
 * merged only while they stay contiguous in both edited and source order, then
 * the largest piece is kept. This gives an explicit, safe policy:
 *   * footage before the element is removed  -> the element shifts earlier;
 *   * footage at either edge is removed      -> the element is trimmed;
 *   * footage in the middle is removed       -> one surviving piece is kept,
 *                                              never a range that jumps footage;
 *   * all of the element's footage is gone   -> the element is dropped.
 *
 * Ranges are stored in edited milliseconds, as the editor and export expect.
 */
export function remapEditedRange(
  previous: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">,
  next: Pick<TimelineDocument, "videoTrack" | "frameRateNum" | "frameRateDen">,
  startMs: number,
  endMs: number,
): RemappedRange | null {
  const { frameRateNum: num, frameRateDen: den } = previous;
  const oldFrame = msToFrame(startMs, num, den);
  const oldEndFrame = Math.max(oldFrame + 1, msToFrame(endMs, num, den));
  const oldWindows = trackWindows(previous);
  const oldWindow = windowAtFrame(oldWindows, oldFrame);
  // Elements always start on footage. An element that somehow starts in a gap
  // has no source anchor and is dropped rather than attached to unrelated clips.
  if (!oldWindow || oldWindow.item.kind !== "clip") return null;

  const sourceStart = oldWindow.item.sourceInFrame + (oldFrame - oldWindow.startFrame);
  const sourceEnd = sourceStart + Math.max(1, oldEndFrame - oldFrame);
  const pieces: SurvivingPiece[] = [];
  for (const window of trackWindows(next)) {
    if (window.item.kind !== "clip") continue;
    const overlapStart = Math.max(sourceStart, window.item.sourceInFrame);
    const overlapEnd = Math.min(sourceEnd, window.item.sourceOutFrame);
    if (overlapEnd <= overlapStart) continue;
    const pieceStart = window.startFrame + (overlapStart - window.item.sourceInFrame);
    const pieceEnd = window.startFrame + (overlapEnd - window.item.sourceInFrame);
    const last = pieces[pieces.length - 1];
    // A split creates two adjacent clips whose source ranges touch. The piece
    // must continue across that split because the edited programme is unchanged.
    if (last && last.lastWindowIndex === window.index - 1 && last.endFrame === pieceStart && last.sourceEnd === overlapStart) {
      last.endFrame = pieceEnd;
      last.sourceEnd = overlapEnd;
      last.lastWindowIndex = window.index;
    } else {
      pieces.push({
        startFrame: pieceStart, endFrame: pieceEnd,
        sourceStart: overlapStart, sourceEnd: overlapEnd, lastWindowIndex: window.index,
      });
    }
  }
  if (pieces.length === 0) return null;
  const best = pieces.reduce((longest, piece) =>
    piece.endFrame - piece.startFrame > longest.endFrame - longest.startFrame ? piece : longest);
  if (best.endFrame - best.startFrame < MIN_ITEM_FRAMES) return null;
  const mappedStart = frameToMs(best.startFrame, num, den);
  const mappedEnd = Math.max(mappedStart + 1, frameToMs(best.endFrame, num, den));
  return { startMs: mappedStart, endMs: mappedEnd };
}

function remapSteps(previous: TimelineDocument, next: TimelineDocument): TimelineStep[] {
  const duration = editedDurationMs(next);
  const mapped = previous.steps
    .map((step) => {
      const range = remapEditedRange(previous, next, step.startMs, step.endMs);
      return range ? { ...step, startMs: range.startMs, endMs: Math.min(range.endMs, duration) } : null;
    })
    .filter((step): step is TimelineStep => step !== null)
    .sort((a, b) => a.startMs - b.startMs);

  const result: TimelineStep[] = [];
  let previousEnd = 0;
  for (const step of mapped) {
    const startMs = Math.max(step.startMs, previousEnd);
    if (startMs >= duration) continue;
    const endMs = Math.min(Math.max(step.endMs, startMs + 1), duration);
    if (endMs <= startMs) continue;
    result.push({ ...step, startMs, endMs });
    previousEnd = endMs;
  }
  if (result.length > 0) return result;

  // The schema requires at least one step. If every step's footage was removed,
  // keep a single manual step over the first surviving clip.
  const firstClip = trackWindows(next).find((window) => window.item.kind === "clip");
  const endMs = firstClip ? Math.max(1, Math.min(duration, frameToMs(firstClip.endFrame, next.frameRateNum, next.frameRateDen))) : Math.max(1, duration);
  return [{
    id: uniqueTimelineId(previous.steps.map((step) => step.id), "manual-recovered-step"),
    title: "New step", description: "Describe what the viewer should do.",
    startMs: 0, endMs, origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null,
  }];
}

function remapZooms(previous: TimelineDocument, next: TimelineDocument): TimelineZoom[] {
  const duration = editedDurationMs(next);
  const mapped: TimelineZoom[] = [];
  for (const zoom of previous.zoomSegments) {
    const range = remapEditedRange(previous, next, zoom.startMs, zoom.endMs);
    if (!range) continue;
    const startMs = clamp(range.startMs, 0, Math.max(0, duration - 1));
    const endMs = clamp(range.endMs, startMs + 1, duration);
    if (endMs <= startMs) continue;
    mapped.push({ ...zoom, startMs, endMs });
  }
  // Trimming two active zooms onto the same footage could make them overlap.
  // Keep the earlier one; the later suggestion stays but becomes inactive.
  const sorted = [...mapped].sort((a, b) => a.startMs - b.startMs);
  let activeEnd = -1;
  return sorted.flatMap((zoom) => {
    if (!isActiveZoom(zoom)) return [zoom];
    if (zoom.startMs < activeEnd) return [];
    activeEnd = zoom.endMs;
    return [zoom];
  });
}

function remapCaptions(previous: TimelineDocument, next: TimelineDocument): TimelineAnnotation[] {
  const duration = editedDurationMs(next);
  return previous.annotations.flatMap((caption) => {
    const range = remapEditedRange(previous, next, caption.startMs, caption.endMs);
    if (!range) return [];
    const startMs = clamp(range.startMs, 0, Math.max(0, duration - 1));
    const endMs = clamp(range.endMs, startMs + 1, duration);
    if (endMs <= startMs) return [];
    return [{ ...caption, startMs, endMs }];
  });
}

function uniqueTimelineId(existing: string[], base: string): string {
  if (!existing.includes(base)) return base;
  let counter = 2;
  while (existing.includes(`${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
}

/**
 * The single remap entry point used by every video-track mutation. Steps, zooms
 * and captions are moved with the footage they describe; nothing is retimed by a
 * naive global offset, which is what would associate an effect with wrong footage.
 */
export function remapTimelineContent(previous: TimelineDocument, next: TimelineDocument): TimelineDocument {
  return {
    ...next,
    steps: remapSteps(previous, next),
    zoomSegments: remapZooms(previous, next),
    annotations: remapCaptions(previous, next),
  };
}

/** Ensure a timeline from an older snapshot still has an editable video track. */
export function withVideoTrack(timeline: TimelineDocument): TimelineDocument {
  if (timeline.videoTrack?.length && timeline.frameRateNum > 0 && timeline.frameRateDen > 0) return timeline;
  const frameRateNum = timeline.frameRateNum > 0 ? timeline.frameRateNum : 30;
  const frameRateDen = timeline.frameRateDen > 0 ? timeline.frameRateDen : 1;
  const frames = sourceFrameCount({ ...timeline, frameRateNum, frameRateDen });
  return {
    ...timeline,
    frameRateNum, frameRateDen,
    videoTrack: timeline.videoTrack?.length
      ? timeline.videoTrack
      : [{ kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: frames }],
  };
}

/** "00:01.0 · f30" for precise trim feedback. */
export function formatSourceFrame(
  timeline: Pick<TimelineDocument, "frameRateNum" | "frameRateDen">,
  sourceFrame: number,
): string {
  const ms = frameToMs(sourceFrame, timeline.frameRateNum, timeline.frameRateDen);
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths} · f${sourceFrame}`;
}

/** Smallest legal edited duration for an element after a trim. */
export const MIN_ELEMENT_MS = MIN_SEGMENT_MS;
