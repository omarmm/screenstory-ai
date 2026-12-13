import { describe, expect, it } from "vitest";
import type { TimelineAnnotation, TimelineStep, TimelineZoom } from "../types";
import {
  MIN_SEGMENT_MS, captionsAt, dragSegment, formatTimecode, freeRange, gapAt, insertStepAt,
  isActiveZoom, moveZoomFocus, tickIntervalSeconds, zoomViewAt,
} from "./timelineMath";

// Same fixture as render.rs tests::zoom so preview and export are checked against the same numbers.
const zoom = (patch: Partial<TimelineZoom> = {}): TimelineZoom => ({
  id: "zoom-a", startMs: 1000, endMs: 4000, x: 0.25, y: 0.25, width: 0.5, height: 0.5,
  targetScale: 1.75, rationale: "Focus", evidenceFrameIds: ["frame-000"], origin: "ai",
  approvalStatus: "accepted", transitionDurationMs: 250, ...patch,
});
const step = (id: string, startMs: number, endMs: number): TimelineStep => ({
  id, title: id, description: "", startMs, endMs, origin: "ai", evidenceFrameIds: ["f"], confidence: 1, evidenceKind: "observed",
});

describe("zoom preview mirrors the FFmpeg zoompan export", () => {
  it("uses the export's activity rule", () => {
    expect(isActiveZoom(zoom({ approvalStatus: "pending" }))).toBe(false);
    expect(isActiveZoom(zoom({ approvalStatus: "rejected", origin: "manual" }))).toBe(false);
    expect(isActiveZoom(zoom({ approvalStatus: "pending", origin: "manual" }))).toBe(true);
  });

  it("is idle outside the segment and for pending suggestions", () => {
    expect(zoomViewAt(500, [zoom()]).scale).toBe(1);
    expect(zoomViewAt(4100, [zoom()]).scale).toBe(1);
    expect(zoomViewAt(2000, [zoom({ approvalStatus: "pending" })]).scale).toBe(1);
  });

  it("ramps in over the transition (frames 30→38 at 30 fps) and holds the target scale", () => {
    // Frame 30 = start: ramp 0. Frame 34: 4/8 of the way. Frame 60: full scale.
    expect(zoomViewAt(1000, [zoom()], 30).scale).toBeCloseTo(1);
    expect(zoomViewAt(34 / 30 * 1000, [zoom()], 30).scale).toBeCloseTo(1 + 0.75 * 0.5);
    expect(zoomViewAt(2000, [zoom()], 30).scale).toBeCloseTo(1.75);
    // Ramp out: frame 116 is 4 frames before the end (frame 120).
    expect(zoomViewAt(116 / 30 * 1000, [zoom()], 30).scale).toBeCloseTo(1 + 0.75 * 0.5);
  });

  it("centres the view on the region and clamps it inside the frame", () => {
    const centred = zoomViewAt(2000, [zoom()]);
    expect(centred.x).toBeCloseTo(0.5 - 1 / (2 * 1.75));
    const corner = zoomViewAt(2000, [zoom({ x: 0.9, y: 0.9, width: 0.1, height: 0.1, targetScale: 2 })]);
    expect(corner.x).toBeCloseTo(0.5); // 1 - 1/2
    expect(corner.y).toBeCloseTo(0.5);
  });
});

describe("captions", () => {
  it("are visible from start (inclusive) to end (exclusive)", () => {
    const caption = { id: "c", startMs: 1000, endMs: 2000 } as TimelineAnnotation;
    expect(captionsAt(999, [caption])).toHaveLength(0);
    expect(captionsAt(1000, [caption])).toHaveLength(1);
    expect(captionsAt(2000, [caption])).toHaveLength(0);
  });
});

describe("segment dragging", () => {
  const steps = [step("a", 0, 1000), step("b", 1000, 3000), step("c", 5000, 6000)];

  it("finds the free range between neighbours", () => {
    expect(freeRange(steps[1], [steps[0], steps[2]], 10000)).toEqual({ min: 1000, max: 5000 });
  });

  it("moves without leaving the free range or changing length", () => {
    const range = { min: 1000, max: 5000 };
    expect(dragSegment(steps[1], "move", 1500, range)).toEqual({ startMs: 2500, endMs: 4500 });
    expect(dragSegment(steps[1], "move", 9000, range)).toEqual({ startMs: 3000, endMs: 5000 });
    expect(dragSegment(steps[1], "move", -9000, range)).toEqual({ startMs: 1000, endMs: 3000 });
  });

  it("trims each edge but keeps a minimum length", () => {
    const range = { min: 1000, max: 5000 };
    expect(dragSegment(steps[1], "start", 5000, range)).toEqual({ startMs: 3000 - MIN_SEGMENT_MS, endMs: 3000 });
    expect(dragSegment(steps[1], "end", 9000, range)).toEqual({ startMs: 1000, endMs: 5000 });
    expect(dragSegment(steps[1], "end", -9000, range)).toEqual({ startMs: 1000, endMs: 1000 + MIN_SEGMENT_MS });
  });
});

describe("adding steps at the playhead", () => {
  it("splits the step under the playhead into two ordered steps", () => {
    const next = insertStepAt([step("a", 0, 4000)], 1500, 10000, "new")!;
    expect(next.map((item) => [item.id, item.startMs, item.endMs])).toEqual([["a", 0, 1500], ["new", 1500, 4000]]);
    expect(next[1].origin).toBe("manual");
    expect(next[1].evidenceFrameIds).toEqual([]);
  });

  it("fills a gap up to three seconds without overlapping the next step", () => {
    const next = insertStepAt([step("a", 0, 1000), step("b", 2000, 3000)], 1000, 10000, "new")!;
    expect(next.map((item) => item.id)).toEqual(["a", "new", "b"]);
    expect(next[1]).toMatchObject({ startMs: 1000, endMs: 2000 });
  });

  it("refuses when there is no room", () => {
    expect(insertStepAt([step("a", 0, 4000)], 30, 10000, "new")).toBeNull();
    expect(gapAt(500, [step("a", 0, 1000)], 10000, 3000)).toBeNull();
  });
});

describe("zoom focus", () => {
  it("moves the region centre and keeps the region inside the frame", () => {
    expect(moveZoomFocus(zoom(), 0.6, 0.4)).toEqual({ x: 0.35, y: 0.15 });
    expect(moveZoomFocus(zoom(), 1, 0)).toEqual({ x: 0.5, y: 0 });
  });
});

describe("formatting", () => {
  it("formats timecodes", () => {
    expect(formatTimecode(0)).toBe("00:00.0");
    expect(formatTimecode(65_340)).toBe("01:05.3");
    expect(formatTimecode(3_725_000)).toBe("1:02:05.0");
  });

  it("chooses readable ruler intervals", () => {
    expect(tickIntervalSeconds(200)).toBe(0.5);
    expect(tickIntervalSeconds(40)).toBe(2);
    expect(tickIntervalSeconds(2)).toBe(60);
  });
});
