import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { FilmstripFrame, TimelineDocument } from "../types";
import {
  MAX_PX_PER_SECOND, MIN_PX_PER_SECOND, blockersFor, clamp, dragSegment, formatTimecode, freeRange,
  isActiveZoom, tickIntervalSeconds,
} from "./timelineMath";
import type { DragMode, Segment, SegmentKind, Selection } from "./timelineMath";

type Props = {
  timeline: TimelineDocument;
  durationMs: number;
  currentMs: number;
  playing: boolean;
  pxPerSecond: number;
  selection: Selection;
  filmstrip: FilmstripFrame[] | null;
  filmstripError: string | null;
  disabled: boolean;
  onSeek: (ms: number) => void;
  onSelect: (selection: Selection) => void;
  onSegmentChange: (kind: SegmentKind, id: string, patch: { startMs: number; endMs: number }) => void;
  onPxPerSecondChange: (value: number) => void;
  onFit: () => void;
};

type Drag = {
  kind: SegmentKind; id: string; mode: DragMode; originX: number; original: Segment;
  range: { min: number; max: number }; moved: boolean;
};

const CLICK_TOLERANCE_PX = 3;
const EDGE_HANDLE_PX = 7;

export default function TimelinePanel(props: Props) {
  const { timeline, durationMs, currentMs, pxPerSecond, selection } = props;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const scrubbingRef = useRef(false);

  const contentWidth = Math.max(1, (durationMs / 1000) * pxPerSecond);
  const msToPx = (ms: number) => (ms / 1000) * pxPerSecond;
  const playheadX = msToPx(currentMs);

  // Keep the playhead in view while playing.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !props.playing) return;
    const visibleEnd = scroller.scrollLeft + scroller.clientWidth;
    if (playheadX > visibleEnd - 40 || playheadX < scroller.scrollLeft) {
      scroller.scrollLeft = Math.max(0, playheadX - 80);
    }
  }, [playheadX, props.playing]);

  function timeFromPointer(clientX: number): number {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return clamp((x / pxPerSecond) * 1000, 0, durationMs);
  }

  function startScrub(event: ReactPointerEvent<HTMLElement>) {
    if (event.button > 0) return;
    scrubbingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    props.onSeek(timeFromPointer(event.clientX));
  }
  function moveScrub(event: ReactPointerEvent<HTMLElement>) {
    if (scrubbingRef.current) props.onSeek(timeFromPointer(event.clientX));
  }
  function endScrub() { scrubbingRef.current = false; }

  function startDrag(event: ReactPointerEvent<HTMLDivElement>, kind: SegmentKind, segment: Segment) {
    if (event.button > 0) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = event.clientX - rect.left;
    const mode: DragMode = props.disabled ? "move"
      : offset <= EDGE_HANDLE_PX ? "start"
        : rect.width - offset <= EDGE_HANDLE_PX ? "end" : "move";
    dragRef.current = {
      kind, id: segment.id, mode, originX: event.clientX, moved: false,
      original: { id: segment.id, startMs: segment.startMs, endMs: segment.endMs },
      range: freeRange(segment, blockersFor(timeline, kind, segment.id), durationMs),
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || props.disabled) return;
    const dx = event.clientX - drag.originX;
    if (!drag.moved && Math.abs(dx) < CLICK_TOLERANCE_PX) return;
    drag.moved = true;
    const next = dragSegment(drag.original, drag.mode, (dx / pxPerSecond) * 1000, drag.range);
    props.onSegmentChange(drag.kind, drag.id, next);
  }
  function endDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && !drag.moved) {
      props.onSelect({ kind: drag.kind, id: drag.id });
      props.onSeek(drag.original.startMs);
    }
  }

  const tick = tickIntervalSeconds(pxPerSecond);
  const ticks: number[] = [];
  for (let seconds = 0; seconds * 1000 <= durationMs; seconds += tick) ticks.push(seconds);

  function segmentBlock(kind: SegmentKind, segment: Segment, label: string, className: string, title: string) {
    const selected = selection?.kind === kind && selection.id === segment.id;
    return (
      <div
        key={segment.id}
        role="button"
        tabIndex={0}
        aria-label={title}
        aria-pressed={selected}
        title={title}
        className={"track-segment " + className + (selected ? " selected" : "")}
        style={{ left: msToPx(segment.startMs), width: Math.max(4, msToPx(segment.endMs - segment.startMs)) }}
        onPointerDown={(event) => startDrag(event, kind, segment)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={() => { dragRef.current = null; }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onSelect({ kind, id: segment.id });
            props.onSeek(segment.startMs);
          }
        }}
      >
        <span className="segment-handle start" aria-hidden="true" />
        <span className="segment-label">{label}</span>
        <span className="segment-handle end" aria-hidden="true" />
      </div>
    );
  }

  const zoomLabel = (scale: number, status: string, origin: string) =>
    scale.toFixed(1) + "×" + (origin === "ai" && status === "pending" ? " · suggested" : status === "rejected" ? " · rejected" : "");

  return (
    <section className="timeline-panel" aria-label="Timeline">
      <div className="timeline-toolbar-row">
        <span className="timeline-title">Timeline</span>
        <span className="timeline-hint">Click to seek · drag blocks to move · drag edges to trim</span>
        <span className="preview-spacer" />
        <button type="button" className="timeline-zoom-button" aria-label="Zoom timeline out" title="Zoom out (−)"
          onClick={() => props.onPxPerSecondChange(clamp(pxPerSecond / 1.5, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND))}>−</button>
        <input
          type="range" aria-label="Timeline zoom" className="timeline-zoom-slider"
          min={Math.log(MIN_PX_PER_SECOND)} max={Math.log(MAX_PX_PER_SECOND)} step={0.01}
          value={Math.log(pxPerSecond)}
          onChange={(event) => props.onPxPerSecondChange(Math.exp(Number(event.target.value)))}
        />
        <button type="button" className="timeline-zoom-button" aria-label="Zoom timeline in" title="Zoom in (+)"
          onClick={() => props.onPxPerSecondChange(clamp(pxPerSecond * 1.5, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND))}>+</button>
        <button type="button" className="timeline-fit-button" onClick={props.onFit}>Fit</button>
      </div>
      <div className="timeline-body">
        <div className="track-labels" aria-hidden="true">
          <div className="track-label ruler-label" />
          <div className="track-label video-label">Video</div>
          <div className="track-label">Steps</div>
          <div className="track-label">Zoom</div>
          <div className="track-label">Captions</div>
        </div>
        <div className="timeline-scroll" ref={scrollRef}>
          <div className="timeline-content" style={{ width: contentWidth }}>
            <div className="timeline-ruler" onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}
              role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={durationMs} aria-valuenow={Math.round(currentMs)}
              aria-valuetext={formatTimecode(currentMs)} tabIndex={-1}>
              {ticks.map((seconds) => (
                <span key={seconds} className="ruler-tick" style={{ left: msToPx(seconds * 1000) }}>
                  {formatTimecode(seconds * 1000).replace(/\.0$/, "")}
                </span>
              ))}
            </div>

            <div className="track video-track" onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
              {props.filmstrip?.map((frame, index, frames) => {
                const next = frames[index + 1]?.timeMs ?? durationMs;
                return (
                  <img key={frame.path} className="filmstrip-frame" src={convertFileSrc(frame.path)} alt="" draggable={false}
                    style={{ left: msToPx(frame.timeMs), width: Math.max(1, msToPx(next - frame.timeMs)) }} />
                );
              })}
              {!props.filmstrip && <span className="track-empty">{props.filmstripError ?? "Loading thumbnails…"}</span>}
            </div>

            <div className="track step-track" onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
              {timeline.steps.map((step, index) => segmentBlock("step", step, (index + 1) + ". " + step.title,
                "step-segment " + step.origin, "Step " + (index + 1) + ": " + step.title))}
            </div>

            <div className="track zoom-track" onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
              {timeline.zoomSegments.map((zoom) => segmentBlock("zoom", zoom, zoomLabel(zoom.targetScale, zoom.approvalStatus, zoom.origin),
                "zoom-segment " + zoom.approvalStatus + " " + zoom.origin + (isActiveZoom(zoom) ? " active" : ""),
                (zoom.origin === "ai" ? "AI zoom " + zoom.approvalStatus : "Zoom") + " " + zoom.targetScale.toFixed(1) + "× at " + formatTimecode(zoom.startMs)))}
              {timeline.zoomSegments.length === 0 && <span className="track-empty">No zooms</span>}
            </div>

            <div className="track caption-track" onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
              {timeline.annotations.map((caption) => segmentBlock("caption", caption, caption.text,
                "caption-segment", "Caption: " + caption.text))}
              {timeline.annotations.length === 0 && <span className="track-empty">No captions</span>}
            </div>

            <div className="timeline-playhead" style={{ transform: `translateX(${playheadX}px)` }} aria-hidden="true" />
          </div>
        </div>
      </div>
    </section>
  );
}
