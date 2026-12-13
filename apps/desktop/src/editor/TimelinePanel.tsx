import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent,
} from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { FilmstripFrame, TimelineDocument, VideoTrackItem } from "../types";
import {
  MAX_PX_PER_SECOND, MIN_PX_PER_SECOND, blockersFor, clamp, dragSegment, formatTimecode, freeRange,
  isActiveZoom, tickIntervalSeconds,
} from "./timelineMath";
import type { DragMode, Segment, SegmentKind, Selection } from "./timelineMath";
import { formatSourceFrame, frameToMs, trackWindows } from "./videoEdit";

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
  onClearSelection: () => void;
  onAddZoomAt: (ms: number) => void;
  onAddCaptionAt: (ms: number) => void;
  onDeleteSelected: () => void;
  onSplitAt: (ms: number) => void;
  onRippleDeleteSelected: () => void;
  onTrimVideo: (id: string, edge: "start" | "end", targetFrame: number) => void;
  onSegmentChange: (kind: SegmentKind, id: string, patch: { startMs: number; endMs: number }) => void;
  onPxPerSecondChange: (value: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onFit: () => void;
};

type Drag = {
  kind: SegmentKind; id: string; mode: DragMode; originX: number; original: Segment;
  range: { min: number; max: number }; moved: boolean;
};

type VideoDrag = {
  id: string;
  edge: "start" | "end";
  originX: number;
  sourceInFrame: number;
  sourceOutFrame: number;
  moved: boolean;
};

type MenuState = { ms: number; x: number; y: number };

const CLICK_TOLERANCE_PX = 3;
const EDGE_HANDLE_PX = 8;
const MENU_WIDTH = 232;
const MENU_HEIGHT = 320;

export default function TimelinePanel(props: Props) {
  const { timeline, durationMs, currentMs, pxPerSecond, selection } = props;
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const videoDragRef = useRef<VideoDrag | null>(null);
  const scrubbingRef = useRef(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement | null>(null);

  const contentWidth = Math.max(1, (durationMs / 1000) * pxPerSecond);
  const msToPx = (ms: number) => (ms / 1000) * pxPerSecond;
  const playheadX = msToPx(currentMs);
  const frameRate = timeline.frameRateNum / timeline.frameRateDen;
  const videoWindows = trackWindows(timeline);
  const videoTrackEmpty = videoWindows.length === 0;
  const selectedVideo = selection?.kind === "video"
    ? timeline.videoTrack.find((item) => item.id === selection.id) ?? null
    : null;

  // Keep the playhead in view while playing.
  useEffect(() => {
    const scroller = timelineScrollRef.current;
    if (!scroller || !props.playing) return;
    const visibleEnd = scroller.scrollLeft + scroller.clientWidth;
    if (playheadX > visibleEnd - 40 || playheadX < scroller.scrollLeft) {
      scroller.scrollLeft = Math.max(0, playheadX - 80);
    }
  }, [playheadX, props.playing]);

  function timeFromPointer(clientX: number): number {
    const scroller = timelineScrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return clamp((x / pxPerSecond) * 1000, 0, durationMs);
  }

  function startScrub(event: ReactPointerEvent<HTMLElement>) {
    if (event.button > 0) return;
    scrubbingRef.current = true;
    // Clicking empty timeline space moves the playhead and clears the selection.
    props.onSelect(null);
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
    // A drag or trim acts on the block under the pointer, so select it immediately.
    props.onSelect({ kind, id: segment.id });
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

  // ---- video track ---------------------------------------------------------------------------
  function videoItemAt(event: ReactPointerEvent<HTMLDivElement>): { edge: "start" | "end" | null } {
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = event.clientX - rect.left;
    if (offset <= EDGE_HANDLE_PX) return { edge: "start" };
    if (rect.width - offset <= EDGE_HANDLE_PX) return { edge: "end" };
    return { edge: null };
  }

  function startVideoPress(event: ReactPointerEvent<HTMLDivElement>, item: VideoTrackItem) {
    if (event.button > 0) return;
    event.stopPropagation();
    props.onSelect({ kind: "video", id: item.id });
    props.onSeek(timeFromPointer(event.clientX));
    if (props.disabled || item.kind === "gap") return;
    const { edge } = videoItemAt(event);
    if (!edge) return;
    videoDragRef.current = {
      id: item.id, edge, originX: event.clientX,
      sourceInFrame: item.sourceInFrame, sourceOutFrame: item.sourceOutFrame, moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveVideoDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = videoDragRef.current;
    if (!drag || props.disabled) return;
    const dx = event.clientX - drag.originX;
    if (!drag.moved && Math.abs(dx) < CLICK_TOLERANCE_PX) return;
    drag.moved = true;
    // One source frame is one edited frame inside a clip. Snap the edge to frames.
    const deltaFrames = Math.round((dx / pxPerSecond) * frameRate);
    const target = drag.edge === "start"
      ? drag.sourceInFrame + deltaFrames
      : drag.sourceOutFrame + deltaFrames;
    props.onTrimVideo(drag.id, drag.edge, target);
  }

  function endVideoDrag() {
    const drag = videoDragRef.current;
    videoDragRef.current = null;
    if (!drag || drag.moved) return;
    props.onSelect({ kind: "video", id: drag.id });
  }

  // ---- context menu -------------------------------------------------------------------------
  function openContextMenu(event: ReactMouseEvent<HTMLElement>, nextSelection?: Selection) {
    event.preventDefault();
    event.stopPropagation();
    if (nextSelection) props.onSelect(nextSelection);
    // Use the click position, not the playhead, and let timeFromPointer apply scroll and zoom.
    setMenu({ ms: timeFromPointer(event.clientX), x: event.clientX, y: event.clientY });
  }

  function openContextMenuFromKeyboard(event: ReactKeyboardEvent<HTMLElement>, kind: SegmentKind | "video", id: string, atMs: number) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    props.onSelect({ kind, id });
    setMenu({ ms: atMs, x: rect.left + 12, y: rect.top + 12 });
  }

  useEffect(() => {
    if (!menu) return;
    firstMenuItemRef.current?.focus();
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [menu]);

  function menuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    if (!items.length) return;
    const index = items.findIndex((item) => item === document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[index === -1 ? 0 : (index + 1) % items.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[index === -1 ? items.length - 1 : (index - 1 + items.length) % items.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === "Escape") {
      // Close only the menu; keep the current selection intact.
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
    } else if (event.key === "Tab") {
      setMenu(null);
    }
  }

  function runMenuAction(action: () => void) {
    setMenu(null);
    action();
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
        aria-haspopup="menu"
        title={title}
        className={"track-segment " + className + (selected ? " selected" : "")}
        style={{ left: msToPx(segment.startMs), width: Math.max(4, msToPx(segment.endMs - segment.startMs)) }}
        onPointerDown={(event) => startDrag(event, kind, segment)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={() => { dragRef.current = null; }}
        onContextMenu={(event) => openContextMenu(event, { kind, id: segment.id })}
        onKeyDown={(event) => {
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
            openContextMenuFromKeyboard(event, kind, segment.id, segment.startMs);
          } else if (event.key === "Enter" || event.key === " ") {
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

  function videoBlock(windowIndex: number) {
    const window = videoWindows[windowIndex];
    const item = window.item;
    const selected = selection?.kind === "video" && selection.id === item.id;
    const startMs = frameToMs(window.startFrame, timeline.frameRateNum, timeline.frameRateDen);
    const endMs = frameToMs(window.endFrame, timeline.frameRateNum, timeline.frameRateDen);
    const left = msToPx(startMs);
    const width = Math.max(6, msToPx(endMs - startMs));
    const key = item.id;
    if (item.kind === "gap") {
      return (
        <div
          key={key}
          role="button"
          tabIndex={0}
          aria-label={"Removed footage gap: " + formatTimecode(startMs) + " to " + formatTimecode(endMs)}
          aria-pressed={selected}
          aria-haspopup="menu"
          title={"Removed footage · " + formatTimecode(endMs - startMs) + " · delete or close with ripple delete"}
          className={"video-gap" + (selected ? " selected" : "")}
          style={{ left, width }}
          onPointerDown={(event) => startVideoPress(event, item)}
          onContextMenu={(event) => openContextMenu(event, { kind: "video", id: item.id })}
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              openContextMenuFromKeyboard(event, "video", item.id, startMs);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              props.onSelect({ kind: "video", id: item.id });
              props.onSeek(startMs);
            }
          }}
        >
          <span className="video-gap-label">Removed · {formatTimecode(endMs - startMs)}</span>
        </div>
      );
    }
    const sourceLabel = formatSourceFrame(timeline, item.sourceInFrame) + " → " + formatSourceFrame(timeline, item.sourceOutFrame);
    const clipNumber = videoWindows.slice(0, windowIndex + 1).filter((entry) => entry.item.kind === "clip").length;
    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        aria-label={"Video clip " + clipNumber + ": " + formatTimecode(startMs) + " to " + formatTimecode(endMs)}
        aria-pressed={selected}
        aria-haspopup="menu"
        title={"Clip " + clipNumber + " · " + formatTimecode(endMs - startMs) + " · source " + sourceLabel}
        className={"track-segment video-segment" + (selected ? " selected" : "")}
        style={{ left, width }}
        onPointerDown={(event) => startVideoPress(event, item)}
        onPointerMove={moveVideoDrag}
        onPointerUp={endVideoDrag}
        onPointerCancel={() => { videoDragRef.current = null; }}
        onContextMenu={(event) => openContextMenu(event, { kind: "video", id: item.id })}
        onKeyDown={(event) => {
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
            openContextMenuFromKeyboard(event, "video", item.id, startMs);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onSelect({ kind: "video", id: item.id });
            props.onSeek(startMs);
          }
        }}
      >
        <span className="segment-handle start" aria-hidden="true" />
        <span className="video-segment-label">
          <strong>{clipNumber}. {formatTimecode(endMs - startMs)}</strong>
          <small>{sourceLabel}</small>
        </span>
        <span className="segment-handle end" aria-hidden="true" />
      </div>
    );
  }

  const zoomLabel = (scale: number, status: string, origin: string) =>
    scale.toFixed(1) + "×" + (origin === "ai" && status === "pending" ? " · suggested" : status === "rejected" ? " · rejected" : "");

  const deletable = selection?.kind === "zoom" || selection?.kind === "caption" || selection?.kind === "video";
  const selectedIsVideo = selection?.kind === "video";
  const menuStyle = menu ? {
    left: clamp(menu.x, 8, Math.max(8, window.innerWidth - MENU_WIDTH - 8)),
    top: clamp(menu.y, 8, Math.max(8, window.innerHeight - MENU_HEIGHT - 8)),
  } : undefined;

  const selectedVideoLabel = selectedVideo && (() => {
    const window = videoWindows.find((entry) => entry.item.id === selectedVideo.id);
    if (!window) return "";
    const startMs = frameToMs(window.startFrame, timeline.frameRateNum, timeline.frameRateDen);
    const endMs = frameToMs(window.endFrame, timeline.frameRateNum, timeline.frameRateDen);
    if (selectedVideo.kind === "gap") {
      return "Gap " + formatTimecode(startMs) + "–" + formatTimecode(endMs) + " · " + formatTimecode(endMs - startMs);
    }
    return "Clip " + formatTimecode(startMs) + "–" + formatTimecode(endMs)
      + " · source " + formatSourceFrame(timeline, selectedVideo.sourceInFrame)
      + "–" + formatSourceFrame(timeline, selectedVideo.sourceOutFrame);
  })();

  return (
    <section className="timeline-panel" aria-label="Timeline">
      <div className="timeline-toolbar-row">
        <span className="timeline-title">Timeline</span>
        <div className="timeline-edit-actions" role="group" aria-label="Video edit actions">
          <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!props.canUndo || props.disabled}
            onClick={props.onUndo}>↶</button>
          <button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!props.canRedo || props.disabled}
            onClick={props.onRedo}>↷</button>
          <button type="button" title="Split the clip under the playhead (Ctrl+B)" disabled={props.disabled}
            onClick={() => props.onSplitAt(currentMs)}>Split</button>
          <button type="button" title="Delete the selected item" disabled={!deletable || props.disabled}
            onClick={props.onDeleteSelected}>Delete</button>
          <button type="button" title="Delete the selected clip and close the gap" disabled={!selectedIsVideo || props.disabled}
            onClick={props.onRippleDeleteSelected}>Ripple delete</button>
        </div>
        <span className="timeline-hint">Click to seek · drag clip edges to trim · right-click for actions</span>
        <span className="preview-spacer" />
        {selectedVideoLabel && <span className="timeline-selection-info" title={selectedVideoLabel}>{selectedVideoLabel}</span>}
        {selection && (
          <button type="button" className="timeline-clear-button" onClick={props.onClearSelection} aria-label="Clear selection">
            Clear selection
          </button>
        )}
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
        <div className="timeline-scroll" ref={timelineScrollRef}>
          <div className="timeline-content" style={{ width: contentWidth }} onContextMenu={(event) => openContextMenu(event)}>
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
                const nextTime = frames[index + 1]?.timeMs ?? timeline.sourceDurationMs;
                // The filmstrip is stored in source time. Draw each thumbnail only
                // inside the clip windows that still contain its footage, at the
                // clip's edited position, so the track never shows removed frames.
                return videoWindows.flatMap((window) => {
                  if (window.item.kind !== "clip") return [];
                  const sourceInMs = frameToMs(window.item.sourceInFrame, timeline.frameRateNum, timeline.frameRateDen);
                  const sourceOutMs = frameToMs(window.item.sourceOutFrame, timeline.frameRateNum, timeline.frameRateDen);
                  if (frame.timeMs < sourceInMs || frame.timeMs >= sourceOutMs) return [];
                  const visibleEnd = Math.min(nextTime, sourceOutMs);
                  if (visibleEnd <= frame.timeMs) return [];
                  const editedStart = frameToMs(window.startFrame, timeline.frameRateNum, timeline.frameRateDen);
                  const leftMs = editedStart + (frame.timeMs - sourceInMs);
                  return [(
                    <img key={window.item.id + "-" + frame.path} className="filmstrip-frame" src={convertFileSrc(frame.path)}
                      alt="" draggable={false}
                      style={{ left: msToPx(leftMs), width: Math.max(1, msToPx(visibleEnd - frame.timeMs)) }} />
                  )];
                });
              })}
              {videoTrackEmpty && <span className="track-empty">Preparing the video track…</span>}
              {videoWindows.map((_, index) => videoBlock(index))}
              {!props.filmstrip && videoWindows.some((window) => window.item.kind === "gap") && (
                <span className="track-empty">{props.filmstripError ?? "Loading thumbnails…"}</span>
              )}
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
      {menu && (
        <div
          ref={menuRef}
          className="timeline-context-menu"
          role="menu"
          aria-label={"Timeline actions at " + formatTimecode(menu.ms)}
          style={menuStyle}
          onKeyDown={menuKeyDown}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="timeline-context-time" aria-hidden="true">{formatTimecode(menu.ms)}</div>
          {selectedIsVideo && (
            <>
              <button ref={firstMenuItemRef} type="button" role="menuitem" disabled={props.disabled}
                onClick={() => runMenuAction(() => props.onSplitAt(menu.ms))}>Split here</button>
              <button type="button" role="menuitem" className="danger" disabled={props.disabled}
                onClick={() => runMenuAction(props.onDeleteSelected)}>Delete clip / gap</button>
              <button type="button" role="menuitem" className="danger" disabled={props.disabled}
                onClick={() => runMenuAction(props.onRippleDeleteSelected)}>Ripple delete (close gap)</button>
              <div className="timeline-context-divider" role="separator" />
            </>
          )}
          <button ref={selectedIsVideo ? undefined : firstMenuItemRef} type="button" role="menuitem" disabled={props.disabled}
            onClick={() => runMenuAction(() => props.onAddZoomAt(menu.ms))}>Add zoom here</button>
          <button type="button" role="menuitem" disabled={props.disabled}
            onClick={() => runMenuAction(() => props.onAddCaptionAt(menu.ms))}>Add caption here</button>
          {/* The timeline schema has no marker type, so no marker action is offered. */}
          {selection && (
            <button type="button" role="menuitem" onClick={() => runMenuAction(props.onClearSelection)}>Clear selection</button>
          )}
          {deletable && !selectedIsVideo && (
            <button type="button" role="menuitem" className="danger" disabled={props.disabled}
              onClick={() => runMenuAction(props.onDeleteSelected)}>Delete selected item</button>
          )}
        </div>
      )}
    </section>
  );
}
