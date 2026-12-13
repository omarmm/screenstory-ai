import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  FilmstripFrame, RecordingMedia, RenderStatus, TimelineAnnotation, TimelineDocument, TimelineStep, TimelineZoom,
} from "../types";
import { TERMINAL_RENDER_STATES, friendlyError } from "../types";
import VideoPreview from "./VideoPreview";
import TimelinePanel from "./TimelinePanel";
import Inspector from "./Inspector";
import TutorialPanel from "./TutorialPanel";
import {
  MAX_PX_PER_SECOND, MIN_PX_PER_SECOND, MIN_SEGMENT_MS, clamp, fitPxPerSecond, gapAt, insertStepAt, isActiveZoom,
} from "./timelineMath";
import type { SegmentKind, Selection } from "./timelineMath";
import "./editor.css";

type Props = {
  timeline: TimelineDocument;
  onTimelineChange: (update: (current: TimelineDocument) => TimelineDocument) => void;
  dirty: boolean;
  saving: boolean;
  renderStatus: RenderStatus | null;
  exportBusy: boolean;
  exportBlockedReason: string | null;
  onSave: () => void;
  onRevert: () => void;
  onExport: () => void;
  onCancelExport: () => void;
  onClose: () => void;
  onError: (message: string) => void;
};

const TRACK_LABEL_WIDTH = 96;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export default function EditorWorkspace(props: Props) {
  const { timeline, onTimelineChange, dirty, saving, renderStatus } = props;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineAreaRef = useRef<HTMLDivElement | null>(null);
  const [media, setMedia] = useState<RecordingMedia | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [filmstrip, setFilmstrip] = useState<FilmstripFrame[] | null>(null);
  const [filmstripError, setFilmstripError] = useState<string | null>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [selection, setSelection] = useState<Selection>(null);
  const [sideTab, setSideTab] = useState<"inspector" | "tutorial">("inspector");

  const durationMs = timeline.sourceDurationMs;
  const rendering = !!renderStatus && !TERMINAL_RENDER_STATES.includes(renderStatus.status);
  const editingLocked = saving;

  // Load the source recording and its thumbnails.
  useEffect(() => {
    let cancelled = false;
    setMedia(null); setMediaError(null); setFilmstrip(null); setFilmstripError(null);
    invoke<RecordingMedia>("get_recording_media", { recordingId: timeline.recordingId })
      .then((result) => {
        if (cancelled) return;
        if (!result?.path) { setMediaError("The original recording could not be loaded."); return; }
        setMedia(result);
      })
      .catch((reason) => { if (!cancelled) setMediaError(friendlyError(reason)); });
    invoke<FilmstripFrame[]>("get_filmstrip", { recordingId: timeline.recordingId })
      .then((frames) => { if (!cancelled) Array.isArray(frames) && frames.length ? setFilmstrip(frames) : setFilmstripError("No thumbnails available."); })
      .catch((reason) => { if (!cancelled) setFilmstripError(friendlyError(reason)); });
    return () => { cancelled = true; };
  }, [timeline.recordingId]);

  const fit = useCallback(() => {
    const width = (timelineAreaRef.current?.clientWidth ?? 0) - TRACK_LABEL_WIDTH - 24;
    setPxPerSecond(fitPxPerSecond(width, durationMs));
  }, [durationMs]);
  useLayoutEffect(() => { fit(); }, [fit]);

  // Playback clock: the <video> element is the single time source for preview and timeline.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const sync = () => setCurrentMs(video.currentTime * 1000);
    const onPlay = () => setPlaying(true);
    const onPause = () => { setPlaying(false); sync(); };
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    video.addEventListener("seeked", sync);
    video.addEventListener("timeupdate", sync);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
      video.removeEventListener("seeked", sync);
      video.removeEventListener("timeupdate", sync);
    };
  }, [media]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video) setCurrentMs(video.currentTime * 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const seek = useCallback((ms: number) => {
    const target = clamp(ms, 0, durationMs);
    setCurrentMs(target);
    const video = videoRef.current;
    if (video) {
      try { video.currentTime = target / 1000; } catch { /* not seekable yet */ }
    }
  }, [durationMs]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.currentTime * 1000 >= durationMs - 50) video.currentTime = 0;
      void Promise.resolve(video.play()).catch(() => props.onError("The recording could not be played."));
    } else {
      video.pause();
    }
  }, [durationMs, props]);

  // ---- timeline mutations -------------------------------------------------------------------
  const updateStep = (id: string, patch: Partial<TimelineStep>) =>
    onTimelineChange((current) => ({ ...current, steps: current.steps.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  const updateZoom = (id: string, patch: Partial<TimelineZoom>) =>
    onTimelineChange((current) => ({ ...current, zoomSegments: current.zoomSegments.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  const updateCaption = (id: string, patch: Partial<TimelineAnnotation>) =>
    onTimelineChange((current) => ({ ...current, annotations: current.annotations.map((item) => item.id === id ? { ...item, ...patch } : item) }));

  function changeSegment(kind: SegmentKind, id: string, patch: { startMs: number; endMs: number }) {
    if (kind === "step") updateStep(id, patch);
    else if (kind === "zoom") updateZoom(id, patch);
    else updateCaption(id, patch);
  }

  function addZoomAtPlayhead() {
    const blockers = timeline.zoomSegments.filter(isActiveZoom);
    const gap = gapAt(currentMs, blockers, durationMs, 2000);
    if (!gap || gap.endMs - gap.startMs < 300) {
      props.onError("There is already a zoom at the playhead. Move the playhead to a free spot on the Zoom track.");
      return;
    }
    const zoom: TimelineZoom = {
      id: "manual-zoom-" + Date.now(), startMs: gap.startMs, endMs: gap.endMs,
      x: 0.25, y: 0.25, width: 0.5, height: 0.5, targetScale: 1.5,
      rationale: "Manual focus region", evidenceFrameIds: [], origin: "manual",
      approvalStatus: "accepted", transitionDurationMs: 250,
    };
    onTimelineChange((current) => ({ ...current, zoomSegments: [...current.zoomSegments, zoom] }));
    setSelection({ kind: "zoom", id: zoom.id });
    setSideTab("inspector");
  }

  function addCaptionAtPlayhead() {
    const startMs = Math.round(clamp(currentMs, 0, durationMs));
    const endMs = Math.min(durationMs, startMs + 3000);
    if (endMs - startMs < MIN_SEGMENT_MS) {
      props.onError("Move the playhead earlier to add a caption.");
      return;
    }
    const template = timeline.annotations[timeline.annotations.length - 1];
    // "mixed" uses Noto Sans Arabic, which also covers Latin text, so any caption text renders correctly.
    const language: TimelineAnnotation["language"] = "mixed";
    const caption: TimelineAnnotation = {
      id: "annotation-" + Date.now(), text: "New caption", language, startMs, endMs,
      x: template?.x ?? 0.5, y: template?.y ?? 0.92, maxWidth: template?.maxWidth ?? 0.84,
      fontSize: template?.fontSize ?? 44, foreground: template?.foreground ?? "#FFFFFF",
      background: template?.background ?? "#000000B3", alignment: template?.alignment ?? "center",
      direction: "auto", origin: "manual",
    };
    onTimelineChange((current) => ({ ...current, annotations: [...current.annotations, caption] }));
    setSelection({ kind: "caption", id: caption.id });
    setSideTab("inspector");
  }

  function addStepAtPlayhead() {
    const id = "manual-" + Date.now();
    const next = insertStepAt(timeline.steps, currentMs, durationMs, id);
    if (!next) {
      props.onError("There's no room for a new step here. Move the playhead further from a step boundary.");
      return;
    }
    onTimelineChange((current) => ({ ...current, steps: next }));
    setSelection({ kind: "step", id });
  }

  function removeStep(id: string) {
    if (timeline.steps.length <= 1) return;
    onTimelineChange((current) => ({ ...current, steps: current.steps.filter((item) => item.id !== id) }));
    setSelection(null);
  }

  function removeSelected() {
    if (!selection) return;
    if (selection.kind === "zoom") {
      onTimelineChange((current) => ({ ...current, zoomSegments: current.zoomSegments.filter((item) => item.id !== selection.id) }));
    } else if (selection.kind === "caption") {
      onTimelineChange((current) => ({ ...current, annotations: current.annotations.filter((item) => item.id !== selection.id) }));
    } else {
      return; // steps are removed from the Tutorial steps panel
    }
    setSelection(null);
  }

  function applyCaptionStyleToAll(style: Pick<TimelineAnnotation, "fontSize" | "foreground" | "background">) {
    onTimelineChange((current) => ({ ...current, annotations: current.annotations.map((item) => ({ ...item, ...style })) }));
  }

  // Drop the selection if its element disappears (e.g. after reverting).
  useEffect(() => {
    if (!selection) return;
    const exists = selection.kind === "step" ? timeline.steps.some((item) => item.id === selection.id)
      : selection.kind === "zoom" ? timeline.zoomSegments.some((item) => item.id === selection.id)
        : timeline.annotations.some((item) => item.id === selection.id);
    if (!exists) setSelection(null);
  }, [timeline, selection]);

  // ---- keyboard ------------------------------------------------------------------------------
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (dirty && !saving) props.onSave();
      return;
    }
    if (isTypingTarget(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 5000 : 1000;
    switch (event.key) {
      case " ": case "k": case "K": event.preventDefault(); togglePlay(); break;
      case "ArrowLeft": event.preventDefault(); seek(currentMs - step); break;
      case "ArrowRight": event.preventDefault(); seek(currentMs + step); break;
      case "Home": event.preventDefault(); seek(0); break;
      case "End": event.preventDefault(); seek(durationMs); break;
      case "Escape": setSelection(null); break;
      case "Delete": case "Backspace": if (!editingLocked) { event.preventDefault(); removeSelected(); } break;
      case "+": case "=": setPxPerSecond((value) => clamp(value * 1.5, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND)); break;
      case "-": case "_": setPxPerSecond((value) => clamp(value / 1.5, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND)); break;
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const selectedZoom = selection?.kind === "zoom" ? timeline.zoomSegments.find((item) => item.id === selection.id) ?? null : null;
  const saveState = saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved";

  function close() {
    if (dirty && !window.confirm("Leave the editor and discard your unsaved changes?")) return;
    videoRef.current?.pause();
    props.onClose();
  }

  return (
    <div className="editor" aria-label="Video editor">
      <header className="editor-header">
        <button type="button" className="editor-back" onClick={close} aria-label="Back to project">‹ Project</button>
        <div className="editor-title">
          <strong>{timeline.sourceFileName}</strong>
          <span className={"editor-save-state" + (dirty ? " dirty" : "")} role="status">{saveState}</span>
        </div>
        <span className="preview-spacer" />
        {dirty && <button type="button" className="text-button editor-discard" onClick={props.onRevert} disabled={saving}>Discard changes</button>}
        <button type="button" className="secondary-button" onClick={props.onSave} disabled={!dirty || saving} title="Save (Ctrl+S)">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className="primary-button" onClick={props.onExport}
          disabled={!!props.exportBlockedReason || props.exportBusy || rendering || dirty || saving}
          title={dirty ? "Save your changes before exporting" : props.exportBlockedReason ?? "Export an MP4 with zooms and captions"}>
          {props.exportBusy ? "Preparing…" : "Export MP4"}
        </button>
      </header>

      {renderStatus && <ExportStrip status={renderStatus} busy={props.exportBusy} onCancel={props.onCancelExport} />}

      <div className="editor-main">
        <VideoPreview
          videoRef={videoRef}
          src={media ? convertFileSrc(media.path) : null}
          media={media}
          mediaError={mediaError}
          timeline={timeline}
          currentMs={currentMs}
          durationMs={durationMs}
          playing={playing}
          editingZoom={selectedZoom}
          onTogglePlay={togglePlay}
          onLoadedDuration={() => undefined}
          onZoomFocusChange={(id, patch) => { if (!editingLocked) updateZoom(id, patch); }}
        />
        <aside className="editor-side">
          <div className="editor-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={sideTab === "inspector"} className={sideTab === "inspector" ? "active" : ""}
              onClick={() => setSideTab("inspector")}>Inspector</button>
            <button type="button" role="tab" aria-selected={sideTab === "tutorial"} className={sideTab === "tutorial" ? "active" : ""}
              onClick={() => setSideTab("tutorial")}>Tutorial steps <span className="tab-count">{timeline.steps.length}</span></button>
          </div>
          <div className="editor-side-body">
            {sideTab === "inspector" ? (
              <Inspector
                timeline={timeline} selection={selection} durationMs={durationMs} currentMs={currentMs} disabled={editingLocked}
                onUpdateStep={updateStep} onUpdateZoom={updateZoom} onUpdateCaption={updateCaption}
                onApplyCaptionStyleToAll={applyCaptionStyleToAll}
                onAddZoom={addZoomAtPlayhead} onAddCaption={addCaptionAtPlayhead} onRemoveSelected={removeSelected}
                onShowTutorial={() => setSideTab("tutorial")}
              />
            ) : (
              <TutorialPanel
                timeline={timeline} selection={selection} currentMs={currentMs} disabled={editingLocked}
                onSelectStep={(item) => { setSelection({ kind: "step", id: item.id }); seek(item.startMs); }}
                onUpdateStep={updateStep} onAddStep={addStepAtPlayhead} onRemoveStep={removeStep}
              />
            )}
          </div>
        </aside>
      </div>

      <div className="editor-timeline" ref={timelineAreaRef}>
        <TimelinePanel
          timeline={timeline} durationMs={durationMs} currentMs={currentMs} playing={playing}
          pxPerSecond={pxPerSecond} selection={selection} filmstrip={filmstrip} filmstripError={filmstripError}
          disabled={editingLocked}
          onSeek={seek}
          onSelect={(next) => { setSelection(next); setSideTab("inspector"); }}
          onSegmentChange={changeSegment}
          onPxPerSecondChange={setPxPerSecond}
          onFit={fit}
        />
      </div>
    </div>
  );
}

function ExportStrip(props: { status: RenderStatus; busy: boolean; onCancel: () => void }) {
  const { status } = props;
  const [watching, setWatching] = useState(false);
  const finished = TERMINAL_RENDER_STATES.includes(status.status);
  const message = status.status === "completed"
    ? "Export ready · " + (status.outputSizeBytes / (1024 * 1024)).toFixed(1) + " MB · " + status.activeZoomCount + " zooms · " + status.annotationCount + " captions" + (status.hasAudio ? " · with audio" : "")
    : status.status === "failed" ? "Export failed (" + (status.errorCode ?? "unknown error") + "). Your recording and timeline are unchanged."
      : status.status === "cancelled" ? "Export cancelled. No partial file was kept."
        : status.status === "interrupted" ? "Screenstory closed during the export. The partial file was removed."
          : status.status === "missing" ? "The exported file is no longer on disk. Export again to recreate it."
            : "Exporting… " + status.progress + "%";
  return (
    <div className={"export-strip " + status.status} aria-live="polite">
      {!finished && <div className="export-strip-progress"><span style={{ width: status.progress + "%" }} /></div>}
      <span className="export-strip-message">{message}</span>
      {status.status === "completed" && status.outputPath && <>
        <code className="export-strip-path" title={status.outputPath}>{status.outputPath}</code>
        <button type="button" className="secondary-button compact" onClick={() => setWatching(true)}>Watch export</button>
      </>}
      {!finished && <button type="button" className="text-button" onClick={props.onCancel} disabled={props.busy}>Cancel export</button>}
      {watching && status.outputPath && (
        <div className="export-viewer" role="dialog" aria-label="Exported video">
          <div className="export-viewer-body">
            <video className="tutorial-preview" controls autoPlay preload="metadata" src={convertFileSrc(status.outputPath)} />
            <button type="button" className="secondary-button" onClick={() => setWatching(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
