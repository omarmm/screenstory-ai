import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from "react";
import type { RecordingMedia, TimelineDocument, TimelineZoom } from "../types";
import { captionsAt, formatTimecode, moveZoomFocus, zoomViewAt } from "./timelineMath";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string | null;
  media: RecordingMedia | null;
  mediaError: string | null;
  timeline: TimelineDocument;
  currentMs: number;
  durationMs: number;
  playing: boolean;
  /** The edit removed all footage at this point, so the programme is black here. */
  inGap: boolean;
  /** Source frame currently mapped to the edited playhead, or null in a gap. */
  sourceFrame: number | null;
  /** When a zoom is selected and playback is paused, its region is shown on the full frame for editing. */
  editingZoom: TimelineZoom | null;
  onTogglePlay: () => void;
  onLoadedDuration: (ms: number) => void;
  onZoomFocusChange: (id: string, patch: Pick<TimelineZoom, "x" | "y">) => void;
};

/** Caption anchor per ASS \an alignment used by render.rs (7 top-left, 9 top-right, 2 bottom-centre). */
const CAPTION_ANCHOR: Record<string, string> = {
  left: "translate(0, 0)",
  right: "translate(-100%, 0)",
  center: "translate(-50%, -100%)",
};

export default function VideoPreview(props: Props) {
  const { videoRef, src, media, mediaError, timeline, currentMs, durationMs, playing, inGap, sourceFrame, editingZoom } = props;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameHeight, setFrameHeight] = useState(0);
  const [dragging, setDragging] = useState(false);

  // Track the rendered frame height so caption font sizes scale like the exported video.
  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    setFrameHeight(element.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setFrameHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [media?.width, media?.height]);

  const showRegionEditor = !!editingZoom && !playing;
  const view = showRegionEditor ? { scale: 1, x: 0, y: 0 } : zoomViewAt(currentMs, timeline.zoomSegments, media?.frameRate);
  const captions = captionsAt(currentMs, timeline.annotations);
  const pxPerVideoPx = media && frameHeight > 0 ? frameHeight / media.height : 0.5;
  const aspect = media ? media.width + " / " + media.height : "16 / 9";

  function regionFromPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const frame = frameRef.current;
    if (!frame || !editingZoom) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const cx = (event.clientX - rect.left) / rect.width;
    const cy = (event.clientY - rect.top) / rect.height;
    props.onZoomFocusChange(editingZoom.id, moveZoomFocus(editingZoom, cx, cy));
  }

  // The visible window at the zoom's target scale, exactly as the export will crop it.
  const region = editingZoom && (() => {
    const scale = editingZoom.targetScale;
    const cx = editingZoom.x + editingZoom.width / 2;
    const cy = editingZoom.y + editingZoom.height / 2;
    const x = Math.max(0, Math.min(1 - 1 / scale, cx - 1 / (2 * scale)));
    const y = Math.max(0, Math.min(1 - 1 / scale, cy - 1 / (2 * scale)));
    return { x, y, size: 1 / scale };
  })();

  return (
    <section className="preview" aria-label="Video preview">
      <div className="preview-stage" ref={stageRef}>
        <div className="preview-frame" ref={frameRef}
          style={{ aspectRatio: aspect, ["--aspect" as string]: media ? media.width / media.height : 16 / 9 } as CSSProperties}>
          <div
            className="preview-zoom-layer"
            style={{ transform: `translate(${-view.x * view.scale * 100}%, ${-view.y * view.scale * 100}%) scale(${view.scale})` }}
          >
            {src && (
              <video
                ref={videoRef}
                className="preview-video"
                src={src}
                preload="auto"
                playsInline
                onLoadedMetadata={(event) => props.onLoadedDuration(Math.round(event.currentTarget.duration * 1000))}
                onClick={props.onTogglePlay}
              />
            )}
          </div>
          {inGap && (
            <div className="preview-gap" aria-label="Removed footage gap">
              <span>Removed footage</span>
            </div>
          )}
          {captions.map((caption) => (
            <div
              key={caption.id}
              className="preview-caption"
              dir={caption.direction}
              style={{
                left: caption.x * 100 + "%",
                top: caption.y * 100 + "%",
                maxWidth: caption.maxWidth * 100 + "%",
                transform: CAPTION_ANCHOR[caption.alignment] ?? "translate(-50%, 0)",
                textAlign: caption.alignment,
                fontSize: caption.fontSize * pxPerVideoPx + "px",
                padding: Math.max(2, 10 * pxPerVideoPx) + "px",
                color: caption.foreground,
                background: caption.background,
                fontFamily: caption.language === "en" ? "'Noto Sans', sans-serif" : "'Noto Sans Arabic', 'Noto Sans', sans-serif",
              }}
            >{caption.text}</div>
          ))}
          {showRegionEditor && region && (
            <div
              className={"preview-region-editor" + (dragging ? " dragging" : "")}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture?.(event.pointerId);
                setDragging(true);
                regionFromPointer(event);
              }}
              onPointerMove={(event) => { if (dragging) regionFromPointer(event); }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              aria-label="Drag to move the zoom focus"
            >
              <div
                className="preview-region"
                style={{ left: region.x * 100 + "%", top: region.y * 100 + "%", width: region.size * 100 + "%", height: region.size * 100 + "%" }}
              >
                <span>{editingZoom!.targetScale.toFixed(1)}× view · drag to move</span>
              </div>
            </div>
          )}
          {!src && (
            <div className="preview-placeholder">
              {mediaError ?? "Loading the recording…"}
            </div>
          )}
        </div>
      </div>
      <div className="preview-controls">
        <button
          type="button"
          className="preview-play"
          onClick={props.onTogglePlay}
          disabled={!src}
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause (Space)" : "Play (Space)"}
        >{playing ? "❚❚" : "▶"}</button>
        <span className="preview-time" aria-label="Playback position">
          <strong>{formatTimecode(currentMs)}</strong> / {formatTimecode(durationMs)}
        </span>
        {sourceFrame !== null && <span className="preview-frame">source f{sourceFrame}</span>}
        {inGap && <span className="preview-badge gap">Removed footage</span>}
        {view.scale > 1.001 && <span className="preview-badge">Zoom {view.scale.toFixed(2)}×</span>}
        {showRegionEditor && <span className="preview-badge">Editing zoom focus</span>}
        <span className="preview-spacer" />
        <button
          type="button"
          className="preview-icon-button"
          onClick={() => void stageRef.current?.requestFullscreen?.().catch(() => undefined)}
          disabled={!src}
          aria-label="Fullscreen preview"
          title="Fullscreen preview"
        >⛶</button>
      </div>
    </section>
  );
}
