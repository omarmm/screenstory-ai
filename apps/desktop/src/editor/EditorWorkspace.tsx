import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  FilmstripFrame, RecordingMedia, RenderStatus, TimelineAnnotation, TimelineDocument, TimelineStep, TimelineZoom,
} from "../types";
import type { VideoTrackItem } from "../types";
import { TERMINAL_RENDER_STATES, friendlyError } from "../types";
import VideoPreview from "./VideoPreview";
import TimelinePanel from "./TimelinePanel";
import Inspector from "./Inspector";
import TutorialPanel from "./TutorialPanel";
import {
  MAX_PX_PER_SECOND, MIN_PX_PER_SECOND, MIN_SEGMENT_MS, clamp, fitPxPerSecond, formatTimecode, gapAt, insertStepAt, isActiveZoom,
} from "./timelineMath";
import type { SegmentKind, Selection } from "./timelineMath";
import {
  deleteVideoItem, editedDurationMs, editedMsToSourceMs, frameToMs, msToFrame, remapTimelineContent,
  splitVideoAt, trackWindows, trimVideoItem, withVideoTrack,
} from "./videoEdit";
import "./editor.css";

type Props = {
  timeline: TimelineDocument;
  onTimelineChange: (update: (current: TimelineDocument) => TimelineDocument) => void;
  dirty: boolean;
  saving: boolean;
  renderStatus: RenderStatus | null;
  /** A just-finished export from this session that has not been dismissed yet. */
  exportCompletion: RenderStatus | null;
  onDismissExportCompletion: () => void;
  onOpenExportFolder: (runId: string) => void;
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
const HISTORY_LIMIT = 60;
const HISTORY_COALESCE_MS = 650;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export default function EditorWorkspace(props: Props) {
  const { timeline: rawTimeline, onTimelineChange, dirty, saving, renderStatus } = props;
  // Older snapshots (or test fixtures) may predate the video track; normalize once
  // so every read below has source frames, a frame rate and at least one clip.
  const timeline = withVideoTrack(rawTimeline);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineAreaRef = useRef<HTMLDivElement | null>(null);
  const [media, setMedia] = useState<RecordingMedia | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [filmstrip, setFilmstrip] = useState<FilmstripFrame[] | null>(null);
  const [filmstripError, setFilmstripError] = useState<string | null>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [inGap, setInGap] = useState(false);
  const [pxPerSecond, setPxPerSecond] = useState(40);
  const [selection, setSelection] = useState<Selection>(null);
  const [sideTab, setSideTab] = useState<"inspector" | "tutorial">("inspector");
  const [undoStack, setUndoStack] = useState<TimelineDocument[]>([]);
  const [redoStack, setRedoStack] = useState<TimelineDocument[]>([]);
  const historyMeta = useRef<{ key: string; at: number } | null>(null);
  const playbackRef = useRef<{ raf: number; wallStart: number; editedStart: number } | null>(null);

  const durationMs = Math.max(1, editedDurationMs(timeline));
  const rendering = !!renderStatus && !TERMINAL_RENDER_STATES.includes(renderStatus.status);
  const editingLocked = saving;
  const windows = trackWindows(timeline);
  const activeWindow = windows.find((window) => {
    const frame = msToFrame(currentMs, timeline.frameRateNum, timeline.frameRateDen);
    return frame >= window.startFrame && frame < window.endFrame;
  }) ?? null;
  const sourceFrame = activeWindow?.item.kind === "clip"
    ? activeWindow.item.sourceInFrame + (msToFrame(currentMs, timeline.frameRateNum, timeline.frameRateDen) - activeWindow.startFrame)
    : null;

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

  const stopPlayback = useCallback(() => {
    if (playbackRef.current) cancelAnimationFrame(playbackRef.current.raf);
    playbackRef.current = null;
    videoRef.current?.pause();
    setPlaying(false);
  }, []);

  // The <video> only ever plays the source range of one clip. The edited clock is
  // authoritative, so playback skips gaps and jumps over removed footage.
  const showEditedPosition = useCallback((editedMs: number, allowPlay: boolean) => {
    const video = videoRef.current;
    const sourceMs = editedMsToSourceMs(timeline, editedMs);
    if (sourceMs === null) {
      setInGap(true);
      video?.pause();
      return;
    }
    setInGap(false);
    if (!video) return;
    const next = sourceMs / 1000;
    if (Math.abs(video.currentTime - next) > 0.09) {
      try { video.currentTime = next; } catch { /* not seekable yet */ }
    }
    if (allowPlay && video.paused) {
      void Promise.resolve(video.play()).catch(() => undefined);
    }
  }, [timeline]);

  const seek = useCallback((ms: number) => {
    const target = clamp(ms, 0, durationMs);
    setCurrentMs(target);
    showEditedPosition(target, false);
  }, [durationMs, showEditedPosition]);

  const togglePlay = useCallback(() => {
    if (playing) { stopPlayback(); return; }
    const video = videoRef.current;
    if (!video) return;
    const start = currentMs >= durationMs - 5 ? 0 : currentMs;
    setCurrentMs(start);
    setPlaying(true);
    playbackRef.current = {
      raf: 0,
      wallStart: typeof performance !== "undefined" ? performance.now() : Date.now(),
      editedStart: start,
    };
    showEditedPosition(start, true);
    const tick = () => {
      const state = playbackRef.current;
      if (!state) return;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const edited = state.editedStart + (now - state.wallStart);
      if (edited >= durationMs) {
        stopPlayback();
        setCurrentMs(durationMs);
        return;
      }
      setCurrentMs(edited);
      showEditedPosition(edited, true);
      state.raf = requestAnimationFrame(tick);
    };
    stateSetRaf(tick);
  }, [currentMs, durationMs, playing, showEditedPosition, stopPlayback]);

  function stateSetRaf(tick: () => void) {
    if (playbackRef.current) playbackRef.current.raf = requestAnimationFrame(tick);
  }

  useEffect(() => () => stopPlayback(), [stopPlayback]);

  // ---- history ------------------------------------------------------------------------------
  function recordHistory(before: TimelineDocument, key?: string) {
    const now = Date.now();
    if (key && historyMeta.current?.key === key && now - historyMeta.current.at < HISTORY_COALESCE_MS) {
      historyMeta.current.at = now;
      return;
    }
    historyMeta.current = key ? { key, at: now } : null;
    setUndoStack((stack) => [...stack.slice(-(HISTORY_LIMIT - 1)), before]);
    setRedoStack([]);
  }

  function applyChange(updater: (current: TimelineDocument) => TimelineDocument, historyKey?: string) {
    const next = updater(timeline);
    if (next === timeline) return;
    recordHistory(timeline, historyKey);
    onTimelineChange(() => next);
  }

  // Clear undo history whenever the timeline is saved or reloaded, because those
  // revisions cannot be replayed safely against a newer project revision.
  // Undoing all the way back to the saved state also makes the editor clean,
  // but that must not wipe the redo stack the user is about to replay.
  const suppressHistoryClear = useRef(false);
  useEffect(() => {
    if (dirty) {
      suppressHistoryClear.current = false;
      return;
    }
    if (suppressHistoryClear.current) {
      suppressHistoryClear.current = false;
      return;
    }
    setUndoStack([]);
    setRedoStack([]);
    historyMeta.current = null;
  }, [dirty, timeline.timelineId]);

  function undo() {
    if (!undoStack.length) return;
    stopPlayback();
    suppressHistoryClear.current = true;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setRedoStack([...redoStack.slice(-(HISTORY_LIMIT - 1)), timeline]);
    historyMeta.current = null;
    onTimelineChange(() => previous);
  }

  function redo() {
    if (!redoStack.length) return;
    stopPlayback();
    suppressHistoryClear.current = true;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(redoStack.slice(0, -1));
    setUndoStack([...undoStack.slice(-(HISTORY_LIMIT - 1)), timeline]);
    historyMeta.current = null;
    onTimelineChange(() => next);
  }

  // ---- timeline mutations -------------------------------------------------------------------
  const updateStep = (id: string, patch: Partial<TimelineStep>) =>
    applyChange((current) => ({ ...current, steps: current.steps.map((item) => item.id === id ? { ...item, ...patch } : item) }), "step:" + id);
  const updateZoom = (id: string, patch: Partial<TimelineZoom>) =>
    applyChange((current) => ({ ...current, zoomSegments: current.zoomSegments.map((item) => item.id === id ? { ...item, ...patch } : item) }), "zoom:" + id);
  const updateCaption = (id: string, patch: Partial<TimelineAnnotation>) =>
    applyChange((current) => ({ ...current, annotations: current.annotations.map((item) => item.id === id ? { ...item, ...patch } : item) }), "caption:" + id);

  function changeSegment(kind: SegmentKind, id: string, patch: { startMs: number; endMs: number }) {
    if (kind === "step") updateStep(id, patch);
    else if (kind === "zoom") updateZoom(id, patch);
    else if (kind === "caption") updateCaption(id, patch);
  }

  function applyVideoItems(items: VideoTrackItem[], historyKey: string) {
    const next = remapTimelineContent(timeline, { ...timeline, videoTrack: items });
    recordHistory(timeline, historyKey);
    onTimelineChange(() => next);
  }

  function trimVideo(id: string, edge: "start" | "end", targetFrame: number) {
    const items = trimVideoItem(timeline, id, edge, targetFrame);
    if (items) applyVideoItems(items, "trim:" + id + ":" + edge);
  }

  function deleteVideo(id: string, ripple: boolean) {
    const items = deleteVideoItem(timeline, id, ripple);
    if (!items) {
      props.onError("The last video clip can't be deleted. The recording must keep at least one clip.");
      return;
    }
    applyVideoItems(items, "delete:" + id + ":" + ripple);
    setSelection(null);
  }

  function splitAt(atMs: number) {
    const result = splitVideoAt(timeline, atMs, timeline.frameRateNum, timeline.frameRateDen);
    if (!result) {
      props.onError("Place the playhead inside a video clip (not in a gap or on a cut) to split it.");
      return;
    }
    applyVideoItems(result.items, "split");
    setSelection({ kind: "video", id: result.rightId });
    setSideTab("inspector");
  }

  function splitAtPlayhead() {
    splitAt(currentMs);
  }

  /**
   * The clip window under (or after) an edited time. Captions and zooms are
   * snapped into a clip so they never start on a black gap, which keeps their
   * source footage unambiguous when later edits remap them.
   */
  function clipRangeAt(atMs: number): { startMs: number; endMs: number } | null {
    const windows = trackWindows(timeline);
    const frame = msToFrame(atMs, timeline.frameRateNum, timeline.frameRateDen);
    const current = windows.find((window) => frame >= window.startFrame && frame < window.endFrame);
    const window = current?.item.kind === "clip" ? current
      : windows.find((entry) => entry.item.kind === "clip" && entry.startFrame > frame);
    if (!window) return null;
    return {
      startMs: frameToMs(window.startFrame, timeline.frameRateNum, timeline.frameRateDen),
      endMs: frameToMs(window.endFrame, timeline.frameRateNum, timeline.frameRateDen),
    };
  }

  function addZoomAt(atMs: number) {
    const range = clipRangeAt(atMs);
    if (!range) {
      props.onError("There is no video footage at that point to zoom.");
      return;
    }
    const at = clamp(atMs < range.startMs ? range.startMs : atMs, range.startMs, range.endMs);
    const blockers = timeline.zoomSegments.filter(isActiveZoom);
    const gap = gapAt(at, blockers, range.endMs, 2000);
    if (!gap || gap.endMs - gap.startMs < 300) {
      props.onError("There is already a zoom at that point. Choose a free spot on the Zoom track.");
      return;
    }
    const zoom: TimelineZoom = {
      id: "manual-zoom-" + Date.now(), startMs: gap.startMs, endMs: Math.min(gap.endMs, range.endMs),
      x: 0.25, y: 0.25, width: 0.5, height: 0.5, targetScale: 1.5,
      rationale: "Manual focus region", evidenceFrameIds: [], origin: "manual",
      approvalStatus: "accepted", transitionDurationMs: 250,
    };
    applyChange((current) => ({ ...current, zoomSegments: [...current.zoomSegments, zoom] }), "add-zoom");
    setSelection({ kind: "zoom", id: zoom.id });
    setSideTab("inspector");
  }

  function addZoomAtPlayhead() {
    addZoomAt(currentMs);
  }

  function addCaptionAt(atMs: number) {
    const range = clipRangeAt(atMs);
    if (!range) {
      props.onError("There is no video footage at that point for a caption.");
      return;
    }
    const startMs = Math.round(clamp(atMs < range.startMs ? range.startMs : atMs, range.startMs, range.endMs));
    const endMs = Math.min(range.endMs, startMs + 3000);
    if (endMs - startMs < MIN_SEGMENT_MS) {
      props.onError("There is no room for a caption there. Choose an earlier point.");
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
    applyChange((current) => ({ ...current, annotations: [...current.annotations, caption] }), "add-caption");
    setSelection({ kind: "caption", id: caption.id });
    setSideTab("inspector");
  }

  function addCaptionAtPlayhead() {
    addCaptionAt(currentMs);
  }

  function addStepAtPlayhead() {
    const id = "manual-" + Date.now();
    const next = insertStepAt(timeline.steps, currentMs, durationMs, id);
    if (!next) {
      props.onError("There's no room for a new step here. Move the playhead further from a step boundary.");
      return;
    }
    applyChange((current) => ({ ...current, steps: next }), "add-step");
    setSelection({ kind: "step", id });
  }

  function removeStep(id: string) {
    if (timeline.steps.length <= 1) return;
    applyChange((current) => ({ ...current, steps: current.steps.filter((item) => item.id !== id) }), "remove-step:" + id);
    setSelection(null);
  }

  function removeSelected() {
    if (!selection) return;
    if (selection.kind === "video") {
      deleteVideo(selection.id, false);
      return;
    }
    if (selection.kind === "zoom") {
      applyChange((current) => ({ ...current, zoomSegments: current.zoomSegments.filter((item) => item.id !== selection.id) }), "remove-zoom:" + selection.id);
    } else if (selection.kind === "caption") {
      applyChange((current) => ({ ...current, annotations: current.annotations.filter((item) => item.id !== selection.id) }), "remove-caption:" + selection.id);
    } else {
      return; // steps are removed from the Tutorial steps panel
    }
    setSelection(null);
  }

  function rippleDeleteSelected() {
    if (selection?.kind !== "video") return;
    deleteVideo(selection.id, true);
  }

  function applyCaptionStyleToAll(style: Pick<TimelineAnnotation, "fontSize" | "foreground" | "background">) {
    applyChange((current) => ({ ...current, annotations: current.annotations.map((item) => ({ ...item, ...style })) }), "caption-style-all");
  }

  // Drop the selection if its element disappears (e.g. after reverting or an undo).
  useEffect(() => {
    if (!selection) return;
    const exists = selection.kind === "step" ? timeline.steps.some((item) => item.id === selection.id)
      : selection.kind === "zoom" ? timeline.zoomSegments.some((item) => item.id === selection.id)
        : selection.kind === "caption" ? timeline.annotations.some((item) => item.id === selection.id)
          : timeline.videoTrack.some((item) => item.id === selection.id);
    if (!exists) setSelection(null);
  }, [timeline, selection]);

  // ---- keyboard ------------------------------------------------------------------------------
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        if (dirty && !saving) props.onSave();
      } else if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        if (!editingLocked) undo();
      } else if (key === "z" || key === "y") {
        event.preventDefault();
        if (!editingLocked) redo();
      } else if (key === "b") {
        event.preventDefault();
        if (!editingLocked) splitAtPlayhead();
      }
      return;
    }
    if (isTypingTarget(event.target) || event.altKey) return;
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
    stopPlayback();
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

      {renderStatus && (
        <ExportStrip
          status={renderStatus}
          busy={props.exportBusy}
          freshCompletion={props.exportCompletion?.runId === renderStatus.runId && renderStatus.status === "completed"}
          onCancel={props.onCancelExport}
          onExportAgain={props.onExport}
          onOpenFolder={props.onOpenExportFolder}
          onDismissCompletion={props.onDismissExportCompletion}
        />
      )}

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
          inGap={inGap}
          sourceFrame={sourceFrame}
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
                onClearSelection={() => setSelection(null)}
                onShowTutorial={() => setSideTab("tutorial")}
                onSplit={splitAtPlayhead} onDeleteVideo={deleteVideo}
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
          onClearSelection={() => setSelection(null)}
          onAddZoomAt={addZoomAt}
          onAddCaptionAt={addCaptionAt}
          onDeleteSelected={removeSelected}
          onSplitAt={(ms) => splitAt(ms)}
          onRippleDeleteSelected={rippleDeleteSelected}
          onTrimVideo={trimVideo}
          onSegmentChange={changeSegment}
          onPxPerSecondChange={setPxPerSecond}
          onUndo={undo}
          onRedo={redo}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onFit={fit}
        />
      </div>
    </div>
  );
}

function ExportStrip(props: {
  status: RenderStatus;
  busy: boolean;
  /** True only for an export that finished during this session and is not dismissed yet. */
  freshCompletion: boolean;
  onCancel: () => void;
  onExportAgain: () => void;
  onOpenFolder: (runId: string) => void;
  onDismissCompletion: () => void;
}) {
  const { status } = props;
  const [watching, setWatching] = useState(false);
  const finished = TERMINAL_RENDER_STATES.includes(status.status);
  const sizeMb = (status.outputSizeBytes / (1024 * 1024)).toFixed(1) + " MB";
  const meta = [
    formatTimecode(Math.round(status.durationSeconds * 1000)),
    status.width > 0 && status.height > 0 ? status.width + " × " + status.height : null,
    sizeMb,
    status.activeZoomCount + " zooms",
    status.annotationCount + " captions",
    status.hasAudio ? "with audio" : null,
  ].filter(Boolean).join(" · ");

  const watchModal = watching && status.outputPath && (
    <div className="export-viewer" role="dialog" aria-label="Exported video">
      <div className="export-viewer-body">
        <video className="tutorial-preview" controls autoPlay preload="metadata" src={convertFileSrc(status.outputPath)} />
        <button type="button" className="secondary-button" onClick={() => setWatching(false)}>Close</button>
      </div>
    </div>
  );

  // The backend only reports "completed" after FFmpeg succeeded, the output was
  // probed/validated, synced and moved into place — and it re-checks the file
  // exists on every status read. A success panel therefore requires both the
  // completed status and an output path, never just process exit.
  if (status.status === "completed" && status.outputPath) {
    if (props.freshCompletion) {
      return (
        <>
          <div className="export-complete" role="status" aria-label="Export completed">
            <div className="export-complete-main">
              <strong>Export completed successfully</strong>
              <span className="export-complete-file">{status.outputFileName}</span>
              <code className="export-complete-path" title={status.outputPath}>{status.outputPath}</code>
              <span className="export-complete-meta">{meta}</span>
            </div>
            <div className="export-complete-actions">
              <button type="button" className="primary-button compact" onClick={() => setWatching(true)}>Watch video</button>
              <button type="button" className="secondary-button compact" onClick={() => props.onOpenFolder(status.runId)}>Open folder</button>
              <button type="button" className="secondary-button compact" disabled={props.busy} onClick={props.onExportAgain}>Export again</button>
              <button type="button" className="text-button" aria-label="Dismiss export completion" onClick={props.onDismissCompletion}>Dismiss</button>
            </div>
          </div>
          {watchModal}
        </>
      );
    }
    return (
      <>
        <div className={"export-strip " + status.status} aria-live="polite">
          <span className="export-strip-message">Last export ready · {status.outputFileName} · {meta}</span>
          <code className="export-strip-path" title={status.outputPath}>{status.outputPath}</code>
          <button type="button" className="secondary-button compact" onClick={() => setWatching(true)}>Watch video</button>
          <button type="button" className="secondary-button compact" onClick={() => props.onOpenFolder(status.runId)}>Open folder</button>
        </div>
        {watchModal}
      </>
    );
  }

  if (status.status === "failed" || status.status === "missing" || status.status === "interrupted") {
    const message = status.status === "failed"
      ? "Export failed (" + (status.errorCode ?? "unknown error") + "). Your recording and timeline are unchanged, and any previous successful export was not deleted."
      : status.status === "missing"
        ? "The exported file “" + status.outputFileName + "” is no longer on disk" + (status.errorCode ? " (" + status.errorCode + ")" : "") + ". Export again to recreate it."
        : "Screenstory closed during the export. The partial file was removed.";
    return (
      <div className={"export-strip " + status.status} aria-live="polite">
        <span className="export-strip-message" role={status.status === "failed" ? "alert" : undefined}>{message}</span>
        <button type="button" className="secondary-button compact" disabled={props.busy} onClick={props.onExportAgain}>Export again</button>
      </div>
    );
  }

  if (status.status === "cancelled") {
    return (
      <div className={"export-strip " + status.status} aria-live="polite">
        <span className="export-strip-message">Export cancelled. No partial file was kept, and your previous exports were not deleted.</span>
        <button type="button" className="secondary-button compact" disabled={props.busy} onClick={props.onExportAgain}>Export again</button>
      </div>
    );
  }

  const phase = status.status === "preparing" ? "Preparing export…"
    : status.status === "validating" ? "Validating export…"
      : status.status === "cancelling" ? "Cancelling export…"
        : "Exporting… " + status.progress + "%";
  return (
    <div className={"export-strip " + status.status} aria-live="polite">
      {!finished && <div className="export-strip-progress"><span style={{ width: status.progress + "%" }} /></div>}
      <span className="export-strip-message">{phase}</span>
      {!finished && <button type="button" className="text-button" onClick={props.onCancel} disabled={props.busy}>Cancel export</button>}
    </div>
  );
}
