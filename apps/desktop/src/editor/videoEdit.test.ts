import { describe, expect, it } from "vitest";
import type { TimelineDocument, VideoTrackItem } from "../types";
import {
  deleteVideoItem, editedDurationMs, editedFrameCount, editedFrameToSource, editedMsToSourceMs,
  frameToMs, msToFrame, remapEditedRange, remapTimelineContent, removeAllGaps, sourceFrameCount,
  sourceFrameToEdited, sourceMsToEditedMs, splitVideoAt, trackWindows, trimVideoItem, withVideoTrack,
} from "./videoEdit";

const clip = (id: string, sourceInFrame: number, sourceOutFrame: number): VideoTrackItem =>
  ({ kind: "clip", id, sourceInFrame, sourceOutFrame });
const gap = (id: string, durationFrames: number): VideoTrackItem =>
  ({ kind: "gap", id, durationFrames });

function timeline(patch: Partial<TimelineDocument> = {}): TimelineDocument {
  return {
    schemaVersion: 3, timelineId: "t1", recordingId: "r1", sourceFileName: "r1.mp4",
    sourceDurationMs: 10_000, sourceAnalysisRunId: "a1", revision: 1,
    createdAtMs: 0, updatedAtMs: 0, status: "draft", language: "en",
    steps: [{
      id: "step-1", title: "One", description: "", startMs: 0, endMs: 2_000,
      origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null,
    }],
    zoomSegments: [], annotations: [], captionGenerationVersion: 1,
    frameRateNum: 30, frameRateDen: 1,
    videoTrack: [clip("clip-1", 0, 300)],
    ...patch,
  };
}

describe("frame grid", () => {
  it("converts frames exactly at 29.97 fps", () => {
    expect(frameToMs(300, 30_000, 1_001)).toBe(10_010);
    expect(msToFrame(10_010, 30_000, 1_001)).toBe(300);
    expect(frameToMs(1, 30, 1)).toBe(33);
    expect(msToFrame(33, 30, 1)).toBe(1);
  });

  it("rounds the source frame count up so the last partial frame is kept", () => {
    expect(sourceFrameCount(timeline())).toBe(300);
    expect(sourceFrameCount(timeline({ frameRateNum: 30_000, frameRateDen: 1_001 }))).toBe(300);
    expect(sourceFrameCount(timeline({ sourceDurationMs: 1_000, frameRateNum: 24, frameRateDen: 1 }))).toBe(24);
  });

  it("edited duration is clips plus gaps, independently of source duration", () => {
    const doc = timeline({ videoTrack: [clip("a", 0, 30), gap("g", 30), clip("b", 90, 120)] });
    expect(editedFrameCount(doc)).toBe(90);
    expect(editedDurationMs(doc)).toBe(3_000);
    expect(trackWindows(doc).map((w) => [w.startFrame, w.endFrame])).toEqual([[0, 30], [30, 60], [60, 90]]);
  });
});

describe("source <-> edited mapping", () => {
  const doc = timeline({ videoTrack: [clip("a", 30, 60), gap("g", 30), clip("b", 150, 180)] });

  it("maps edited frames to source frames inside clips only", () => {
    expect(editedFrameToSource(doc, 0)?.sourceFrame).toBe(30);
    expect(editedFrameToSource(doc, 45)).toBeNull(); // gap occupies edited frames 30..60
    expect(editedFrameToSource(doc, 60)?.sourceFrame).toBe(150);
  });

  it("maps source frames back, and removed footage has no edited position", () => {
    expect(sourceFrameToEdited(doc, 45)?.frame).toBe(15);
    expect(sourceFrameToEdited(doc, 90)).toBeNull(); // trimmed away
    expect(sourceFrameToEdited(doc, 165)?.frame).toBe(75);
  });

  it("maps milliseconds consistently and treats the programme end as the last clip out", () => {
    expect(editedMsToSourceMs(doc, 500)).toBe(1_500); // edited f15 -> source f45
    expect(editedMsToSourceMs(doc, 1_500)).toBeNull(); // inside the gap
    expect(editedMsToSourceMs(doc, 3_000)).toBe(6_000); // End key -> last clip source-out
    expect(sourceMsToEditedMs(doc, 5_000)).toBe(2_000);
    expect(sourceMsToEditedMs(doc, 3_000)).toBeNull();
  });
});

describe("split", () => {
  it("splits at the exact source frame without changing edited duration", () => {
    const doc = timeline();
    const result = splitVideoAt(doc, 1_000, 30, 1)!; // edited f30
    expect(result).not.toBeNull();
    expect(result.items).toEqual([clip("clip-1", 0, 30), clip("clip-1-b", 30, 300)]);
    expect(editedDurationMs({ ...doc, videoTrack: result.items })).toBe(editedDurationMs(doc));
    // The original document is untouched (non-destructive).
    expect(doc.videoTrack).toEqual([clip("clip-1", 0, 300)]);
  });

  it("refuses to split in a gap or on a cut boundary", () => {
    const doc = timeline({ videoTrack: [clip("a", 0, 30), gap("g", 30), clip("b", 60, 90)] });
    expect(splitVideoAt(doc, 1_500, 30, 1)).toBeNull(); // gap
    expect(splitVideoAt(doc, 0, 30, 1)).toBeNull(); // start boundary
    expect(splitVideoAt(doc, 1_000, 30, 1)).toBeNull(); // clip/gap boundary
    expect(splitVideoAt(doc, 3_000, 30, 1)).toBeNull(); // end boundary
  });

  it("makes repeated splits with unique ids", () => {
    const doc = timeline();
    const first = splitVideoAt(doc, 5_000, 30, 1)!;
    const second = splitVideoAt({ ...doc, videoTrack: first.items }, 1_000, 30, 1)!;
    const ids = second.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(second.items).toHaveLength(3);
  });
});

describe("trim", () => {
  it("trims start and end by absolute source frame", () => {
    const doc = timeline();
    expect(trimVideoItem(doc, "clip-1", "start", 30)).toEqual([clip("clip-1", 30, 300)]);
    expect(trimVideoItem(doc, "clip-1", "end", 90)).toEqual([clip("clip-1", 0, 90)]);
  });

  it("clamps trims to one frame minimum and to the recording bounds", () => {
    const doc = timeline();
    expect(trimVideoItem(doc, "clip-1", "start", 9_999)).toEqual([clip("clip-1", 299, 300)]);
    expect(trimVideoItem(doc, "clip-1", "end", 9_999)).toEqual([clip("clip-1", 0, 300)]);
    expect(trimVideoItem(doc, "clip-1", "start", -50)).toEqual([clip("clip-1", 0, 300)]);
    expect(trimVideoItem(doc, "missing", "start", 10)).toBeNull();
  });

  it("trims a gap by duration in frames", () => {
    const doc = timeline({ videoTrack: [clip("a", 0, 30), gap("g", 30)] });
    expect(trimVideoItem(doc, "g", "start", 60)).toEqual([clip("a", 0, 30), gap("g", 60)]);
    expect(trimVideoItem(doc, "g", "start", 0)).toEqual([clip("a", 0, 30), gap("g", 1)]);
  });

  it("does not mutate the source track when trimming", () => {
    const doc = timeline();
    trimVideoItem(doc, "clip-1", "end", 30);
    expect(doc.videoTrack[0]).toEqual(clip("clip-1", 0, 300));
  });
});

describe("delete and ripple delete", () => {
  const doc = timeline({ videoTrack: [clip("a", 0, 30), clip("b", 60, 90), clip("c", 120, 150)] });

  it("plain delete replaces a clip with a gap of the same length", () => {
    const items = deleteVideoItem(doc, "b", false)!;
    expect(items).toEqual([clip("a", 0, 30), gap("b-gap", 30), clip("c", 120, 150)]);
    expect(editedDurationMs({ ...doc, videoTrack: items })).toBe(editedDurationMs(doc));
  });

  it("ripple delete removes the clip and closes the hole", () => {
    const items = deleteVideoItem(doc, "b", true)!;
    expect(items).toEqual([clip("a", 0, 30), clip("c", 120, 150)]);
    expect(editedDurationMs({ ...doc, videoTrack: items })).toBe(2_000);
    // Later footage keeps its source range, just earlier on the edited clock.
    expect(editedMsToSourceMs({ ...doc, videoTrack: items }, 1_000)).toBe(4_000);
  });

  it("never deletes the last remaining clip and collapses adjacent gaps", () => {
    expect(deleteVideoItem(timeline(), "clip-1", true)).toBeNull();
    expect(deleteVideoItem(timeline(), "clip-1", false)).toBeNull();
    const withGaps = timeline({ videoTrack: [clip("a", 0, 30), clip("b", 30, 60), clip("c", 60, 90)] });
    const once = deleteVideoItem(withGaps, "a", false)!;
    const twice = deleteVideoItem({ ...withGaps, videoTrack: once }, "b", false)!;
    expect(twice).toEqual([gap("a-gap", 60), clip("c", 60, 90)]);
  });

  it("deleting a gap always closes it, and removeAllGaps keeps clip order", () => {
    const withGap = timeline({ videoTrack: [clip("a", 0, 30), gap("g", 30), clip("b", 60, 90)] });
    expect(deleteVideoItem(withGap, "g", false)).toEqual([clip("a", 0, 30), clip("b", 60, 90)]);
    expect(removeAllGaps(withGap)).toEqual([clip("a", 0, 30), clip("b", 60, 90)]);
    expect(removeAllGaps(timeline({ videoTrack: [gap("g", 30)] }))).toBeNull();
  });
});

describe("remapping annotations onto edited time", () => {
  const previous = timeline({
    steps: [
      { id: "s1", title: "First", description: "", startMs: 0, endMs: 1_000, origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null },
      { id: "s2", title: "Second", description: "", startMs: 1_000, endMs: 3_000, origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null },
      { id: "s3", title: "Third", description: "", startMs: 6_000, endMs: 8_000, origin: "manual", evidenceFrameIds: [], confidence: null, evidenceKind: null },
    ],
    zoomSegments: [{
      id: "z1", startMs: 1_000, endMs: 3_000, x: 0.2, y: 0.2, width: 0.4, height: 0.4,
      targetScale: 1.5, rationale: "", evidenceFrameIds: [], origin: "manual",
      approvalStatus: "accepted", transitionDurationMs: 250,
    }],
    annotations: [{
      id: "c1", text: "Hello", language: "en", startMs: 6_000, endMs: 8_000,
      x: 0.5, y: 0.92, maxWidth: 0.84, fontSize: 44, foreground: "#FFFFFF",
      background: "#000000B3", alignment: "center", direction: "auto", origin: "manual",
    }],
  });

  it("shifts elements earlier when footage before them is ripple-deleted", () => {
    // Remove source frames 0..30 (edited 0..1000ms); everything after shifts by 1s.
    const next = { ...previous, videoTrack: [clip("x", 30, 300)] };
    expect(remapEditedRange(previous, next, 6_000, 8_000)).toEqual({ startMs: 5_000, endMs: 7_000 });
    const remapped = remapTimelineContent(previous, next);
    expect(remapped.steps.map((s) => [s.startMs, s.endMs])).toEqual([[0, 2_000], [5_000, 7_000]]);
    expect(remapped.zoomSegments).toHaveLength(1);
    expect(remapped.annotations[0]).toMatchObject({ startMs: 5_000, endMs: 7_000 });
  });

  it("trims an element when its start or end footage is removed", () => {
    // Keep only source 60..180 (edited 2000..6000ms in the old track).
    const next = { ...previous, videoTrack: [clip("x", 60, 180)] };
    expect(remapEditedRange(previous, next, 1_000, 3_000)).toEqual({ startMs: 0, endMs: 1_000 });
    expect(remapEditedRange(previous, next, 6_000, 8_000)).toBeNull(); // fully removed
    const remapped = remapTimelineContent(previous, next);
    expect(remapped.annotations).toEqual([]);
    // s3 (6000-8000) entirely removed; s1 (0-1000) entirely removed; s2 trimmed.
    expect(remapped.steps.map((s) => s.id)).toEqual(["s2"]);
  });

  it("keeps only the largest surviving piece when the middle is removed, never a jump range", () => {
    // Old element covers source 30..210 (edited 1000..7000). New track keeps
    // source 30..90 and 150..210, deleting the middle 90..150.
    const next = { ...previous, videoTrack: [clip("x", 30, 90), clip("y", 150, 210)] };
    const range = remapEditedRange(previous, next, 1_000, 7_000);
    // Both pieces are 60 frames / 2000ms; the first (earliest in the new track) wins.
    expect(range).toEqual({ startMs: 0, endMs: 2_000 });
  });

  it("an unchanged programme (a split) remaps elements to themselves", () => {
    const split = splitVideoAt(previous, 2_000, 30, 1)!;
    const next = { ...previous, videoTrack: split.items };
    expect(remapEditedRange(previous, next, 1_000, 3_000)).toEqual({ startMs: 1_000, endMs: 3_000 });
    const remapped = remapTimelineContent(previous, next);
    expect(remapped.steps).toEqual(previous.steps);
    expect(remapped.zoomSegments).toEqual(previous.zoomSegments);
    expect(remapped.annotations).toEqual(previous.annotations);
  });

  it("guarantees at least one tutorial step even when every step's footage is deleted", () => {
    const next = { ...previous, videoTrack: [clip("x", 270, 300)] }; // only the last second survives
    const remapped = remapTimelineContent(previous, next);
    expect(remapped.steps.length).toBeGreaterThanOrEqual(1);
    expect(remapped.steps[0].endMs).toBeLessThanOrEqual(editedDurationMs(next));
    for (let i = 1; i < remapped.steps.length; i += 1) {
      expect(remapped.steps[i].startMs).toBeGreaterThanOrEqual(remapped.steps[i - 1].endMs);
    }
  });

  it("drops a later overlapping active zoom instead of overlapping zooms", () => {
    const doc = timeline({
      zoomSegments: [
        {
          id: "z1", startMs: 0, endMs: 2_000, x: 0.2, y: 0.2, width: 0.4, height: 0.4, targetScale: 1.5,
          rationale: "", evidenceFrameIds: [], origin: "manual", approvalStatus: "accepted", transitionDurationMs: 250,
        },
        {
          id: "z2", startMs: 1_000, endMs: 3_000, x: 0.2, y: 0.2, width: 0.4, height: 0.4, targetScale: 2,
          rationale: "", evidenceFrameIds: [], origin: "manual", approvalStatus: "accepted", transitionDurationMs: 250,
        },
      ],
    });
    // Trimming away source 0..30 pulls z2 onto z1's remapped range.
    const next = { ...doc, videoTrack: [clip("x", 30, 300)] };
    const remapped = remapTimelineContent(doc, next);
    expect(remapped.zoomSegments.map((z) => z.id)).toEqual(["z1"]);
  });
});

describe("persistence-shaped behaviour", () => {
  it("a video track survives a JSON save/reopen round trip unchanged", () => {
    const doc = timeline({ videoTrack: [clip("a", 0, 30), gap("g", 15), clip("b", 60, 300)] });
    const reopened = JSON.parse(JSON.stringify(doc)) as TimelineDocument;
    expect(reopened.videoTrack).toEqual(doc.videoTrack);
    expect(editedDurationMs(reopened)).toBe(editedDurationMs(doc));
    expect(editedMsToSourceMs(reopened, 2_000)).toBe(editedMsToSourceMs(doc, 2_000));
  });

  it("withVideoTrack gives a pre-v3 snapshot one full-length clip and keeps timing", () => {
    const legacy = { ...timeline(), schemaVersion: 2, frameRateNum: 0, frameRateDen: 0, videoTrack: [] } as TimelineDocument;
    const upgraded = withVideoTrack(legacy);
    expect(upgraded.frameRateNum).toBe(30);
    expect(upgraded.videoTrack).toEqual([clip("clip-1", 0, 300)]);
    expect(editedDurationMs(upgraded)).toBe(10_000);
    // Already-upgraded timelines pass through untouched.
    const current = timeline({ videoTrack: [clip("x", 10, 20)] });
    expect(withVideoTrack(current)).toBe(current);
  });
});
