import { useEffect, useState } from "react";
import type { TimelineAnnotation, TimelineDocument, TimelineStep, TimelineZoom } from "../types";
import { MIN_SEGMENT_MS, clamp, formatTimecode } from "./timelineMath";
import type { Selection } from "./timelineMath";
import { formatSourceFrame, frameToMs, itemFrames, trackWindows } from "./videoEdit";

type Props = {
  timeline: TimelineDocument;
  selection: Selection;
  durationMs: number;
  currentMs: number;
  disabled: boolean;
  onUpdateStep: (id: string, patch: Partial<TimelineStep>) => void;
  onUpdateZoom: (id: string, patch: Partial<TimelineZoom>) => void;
  onUpdateCaption: (id: string, patch: Partial<TimelineAnnotation>) => void;
  onApplyCaptionStyleToAll: (style: Pick<TimelineAnnotation, "fontSize" | "foreground" | "background">) => void;
  onAddZoom: () => void;
  onAddCaption: () => void;
  onSplit: () => void;
  onDeleteVideo: (id: string, ripple: boolean) => void;
  onRemoveSelected: () => void;
  onClearSelection: () => void;
  onShowTutorial: () => void;
};

export function colorWithOpacity(hex: string, opacityPercent: number): string {
  const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000";
  const alpha = Math.round(clamp(opacityPercent, 0, 100) * 255 / 100).toString(16).padStart(2, "0").toUpperCase();
  return normalized + alpha;
}
export function colorOpacityPercent(value: string): number {
  if (!/^#[0-9a-f]{8}$/i.test(value)) return 100;
  return Math.round(parseInt(value.slice(7, 9), 16) / 255 * 100);
}

/** A number field that lets the user type freely and commits on blur or Enter. */
function NumberField(props: {
  label: string; value: number; min: number; max: number; step: number; disabled?: boolean;
  format?: (value: number) => string; onCommit: (value: number) => void; suffix?: string;
}) {
  const format = props.format ?? ((value: number) => String(value));
  const [draft, setDraft] = useState(format(props.value));
  useEffect(() => { setDraft(format(props.value)); }, [props.value]); // eslint-disable-line react-hooks/exhaustive-deps
  function commit() {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || draft.trim() === "") { setDraft(format(props.value)); return; }
    const value = clamp(parsed, props.min, props.max);
    setDraft(format(value));
    if (value !== props.value) props.onCommit(value);
  }
  return (
    <label className="inspector-field">
      <span>{props.label}</span>
      <span className="inspector-input-wrap">
        <input type="number" aria-label={props.label} value={draft} min={props.min} max={props.max} step={props.step}
          disabled={props.disabled}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} />
        {props.suffix && <small>{props.suffix}</small>}
      </span>
    </label>
  );
}

/** Start/end editing in seconds; the model stays in milliseconds. */
function TimingFields(props: { startMs: number; endMs: number; durationMs: number; disabled: boolean; onChange: (patch: { startMs?: number; endMs?: number }) => void }) {
  const seconds = (value: number) => (value / 1000).toFixed(1);
  return (
    <div className="inspector-row">
      <NumberField label="Start" suffix="s" value={props.startMs / 1000} min={0} max={(props.endMs - MIN_SEGMENT_MS) / 1000} step={0.1}
        disabled={props.disabled} format={(value) => seconds(value * 1000)}
        onCommit={(value) => props.onChange({ startMs: Math.round(value * 1000) })} />
      <NumberField label="End" suffix="s" value={props.endMs / 1000} min={(props.startMs + MIN_SEGMENT_MS) / 1000} max={props.durationMs / 1000} step={0.1}
        disabled={props.disabled} format={(value) => seconds(value * 1000)}
        onCommit={(value) => props.onChange({ endMs: Math.round(value * 1000) })} />
    </div>
  );
}

/**
 * Creation actions stay visible for every inspector state, so selecting an
 * existing block never hides the fastest way to add a zoom or caption.
 */
function CreateAtPlayhead(props: Pick<Props, "currentMs" | "disabled" | "selection" | "onAddZoom" | "onAddCaption" | "onClearSelection">) {
  return (
    <section className="inspector-create" aria-label="Create at playhead">
      <div className="inspector-create-top">
        <span className="inspector-create-time">Playhead · {formatTimecode(props.currentMs)}</span>
        {props.selection && (
          <button type="button" className="text-button inspector-clear" onClick={props.onClearSelection}>Clear selection</button>
        )}
      </div>
      <div className="inspector-actions">
        <button type="button" className="secondary-button compact" disabled={props.disabled} onClick={props.onAddZoom}>＋ Add zoom at playhead</button>
        <button type="button" className="secondary-button compact" disabled={props.disabled} onClick={props.onAddCaption}>＋ Add caption at playhead</button>
      </div>
    </section>
  );
}

export default function Inspector(props: Props) {
  const { timeline, selection, disabled } = props;
  const step = selection?.kind === "step" ? timeline.steps.find((item) => item.id === selection.id) : undefined;
  const zoom = selection?.kind === "zoom" ? timeline.zoomSegments.find((item) => item.id === selection.id) : undefined;
  const caption = selection?.kind === "caption" ? timeline.annotations.find((item) => item.id === selection.id) : undefined;
  const video = selection?.kind === "video" ? timeline.videoTrack.find((item) => item.id === selection.id) : undefined;

  if (video) {
    const windows = trackWindows(timeline);
    const window = windows.find((entry) => entry.item.id === video.id);
    const startMs = window ? frameToMs(window.startFrame, timeline.frameRateNum, timeline.frameRateDen) : 0;
    const endMs = window ? frameToMs(window.endFrame, timeline.frameRateNum, timeline.frameRateDen) : 0;
    const clipNumber = video.kind === "clip"
      ? windows.filter((entry) => entry.item.kind === "clip").findIndex((entry) => entry.item.id === video.id) + 1
      : 0;
    return (
      <div className="inspector" aria-label="Video clip properties">
        <CreateAtPlayhead {...props} />
        <header className="inspector-header">
          <span className="inspector-kind video">{video.kind === "clip" ? "Video clip " + clipNumber : "Removed footage"}</span>
          <span className="inspector-origin">{video.kind === "clip" ? "Non-destructive edit" : "Gap left by delete"}</span>
        </header>
        <dl className="inspector-facts">
          <dt>Edited</dt>
          <dd>{formatTimecode(startMs)} – {formatTimecode(endMs)}</dd>
          <dt>Duration</dt>
          <dd>{formatTimecode(frameToMs(itemFrames(video), timeline.frameRateNum, timeline.frameRateDen))}</dd>
          {video.kind === "clip" ? (
            <>
              <dt>Source in</dt>
              <dd>{formatSourceFrame(timeline, video.sourceInFrame)}</dd>
              <dt>Source out</dt>
              <dd>{formatSourceFrame(timeline, video.sourceOutFrame)}</dd>
            </>
          ) : (
            <>
              <dt>Frames</dt>
              <dd>{video.durationFrames}</dd>
            </>
          )}
        </dl>
        <p className="inspector-note">
          {video.kind === "clip"
            ? "Drag the clip edges on the Video track to trim frame-accurately. The original recording is never modified."
            : "This gap keeps the timing of later footage. Ripple delete closes it and pulls later footage earlier."}
        </p>
        <div className="inspector-actions">
          {video.kind === "clip" && (
            <button type="button" className="secondary-button compact" disabled={disabled} onClick={props.onSplit}>Split at playhead</button>
          )}
          <button type="button" className="secondary-button compact" disabled={disabled}
            onClick={() => props.onDeleteVideo(video.id, false)}>{video.kind === "clip" ? "Delete (leave gap)" : "Delete gap"}</button>
          <button type="button" className="text-button danger-text" disabled={disabled}
            onClick={() => props.onDeleteVideo(video.id, true)}>Ripple delete</button>
        </div>
      </div>
    );
  }

  if (step) {
    const index = timeline.steps.findIndex((item) => item.id === step.id);
    return (
      <div className="inspector" aria-label="Step properties">
        <CreateAtPlayhead {...props} />
        <header className="inspector-header">
          <span className="inspector-kind step">Step {index + 1}</span>
          <span className="inspector-origin">{step.origin === "ai" ? "From AI analysis" : "Added by you"}</span>
        </header>
        <label className="inspector-field">
          <span>Title</span>
          <input aria-label="Step title" value={step.title} maxLength={160} disabled={disabled}
            onChange={(event) => props.onUpdateStep(step.id, { title: event.target.value })} />
        </label>
        <label className="inspector-field">
          <span>Instruction</span>
          <textarea aria-label="Step instruction" value={step.description} maxLength={1200} rows={4} disabled={disabled}
            onChange={(event) => props.onUpdateStep(step.id, { description: event.target.value })} />
        </label>
        <TimingFields startMs={step.startMs} endMs={step.endMs} durationMs={props.durationMs} disabled={disabled}
          onChange={(patch) => props.onUpdateStep(step.id, patch)} />
        <p className="inspector-note">Steps can't overlap. Drag the step's edges on the timeline to adjust it next to its neighbours.</p>
        <button type="button" className="secondary-button compact" onClick={props.onShowTutorial}>Open in Tutorial steps</button>
      </div>
    );
  }

  if (zoom) {
    const isSuggestion = zoom.origin === "ai";
    const centerX = zoom.x + zoom.width / 2;
    const centerY = zoom.y + zoom.height / 2;
    return (
      <div className="inspector" aria-label="Zoom properties">
        <CreateAtPlayhead {...props} />
        <header className="inspector-header">
          <span className="inspector-kind zoom">Zoom</span>
          <span className="inspector-origin">
            {isSuggestion ? (zoom.approvalStatus === "pending" ? "AI suggestion · not applied yet" : zoom.approvalStatus === "accepted" ? "AI suggestion · applied" : "AI suggestion · rejected") : "Added by you"}
          </span>
        </header>
        {isSuggestion && zoom.rationale && <p className="inspector-note">{zoom.rationale}</p>}
        {isSuggestion && (
          <div className="inspector-actions">
            <button type="button" className="primary-button compact" disabled={disabled || zoom.approvalStatus === "accepted"}
              onClick={() => props.onUpdateZoom(zoom.id, { approvalStatus: "accepted" })}>Apply zoom</button>
            <button type="button" className="secondary-button compact" disabled={disabled || zoom.approvalStatus === "rejected"}
              onClick={() => props.onUpdateZoom(zoom.id, { approvalStatus: "rejected" })}>Reject</button>
            {zoom.approvalStatus !== "pending" && (
              <button type="button" className="text-button" disabled={disabled}
                onClick={() => props.onUpdateZoom(zoom.id, { approvalStatus: "pending" })}>Undo decision</button>
            )}
          </div>
        )}
        <TimingFields startMs={zoom.startMs} endMs={zoom.endMs} durationMs={props.durationMs} disabled={disabled}
          onChange={(patch) => props.onUpdateZoom(zoom.id, patch)} />
        <div className="inspector-row">
          <NumberField label="Scale" suffix="×" value={zoom.targetScale} min={1} max={3} step={0.1} disabled={disabled}
            format={(value) => value.toFixed(2)} onCommit={(value) => props.onUpdateZoom(zoom.id, { targetScale: Math.round(value * 100) / 100 })} />
          <NumberField label="Ease" suffix="s" value={zoom.transitionDurationMs / 1000} min={0} max={1.5} step={0.05} disabled={disabled}
            format={(value) => value.toFixed(2)} onCommit={(value) => props.onUpdateZoom(zoom.id, { transitionDurationMs: Math.round(value * 1000) })} />
        </div>
        <div className="inspector-row">
          <NumberField label="Focus X" suffix="%" value={Math.round(centerX * 100)} min={Math.ceil(zoom.width * 50)} max={Math.floor(100 - zoom.width * 50)} step={1} disabled={disabled}
            onCommit={(value) => props.onUpdateZoom(zoom.id, { x: Math.round((value / 100 - zoom.width / 2) * 10000) / 10000 })} />
          <NumberField label="Focus Y" suffix="%" value={Math.round(centerY * 100)} min={Math.ceil(zoom.height * 50)} max={Math.floor(100 - zoom.height * 50)} step={1} disabled={disabled}
            onCommit={(value) => props.onUpdateZoom(zoom.id, { y: Math.round((value / 100 - zoom.height / 2) * 10000) / 10000 })} />
        </div>
        <p className="inspector-note">Pause and drag the frame in the preview to move the focus point.</p>
        <button type="button" className="text-button danger-text" disabled={disabled} onClick={props.onRemoveSelected}>Remove zoom</button>
      </div>
    );
  }

  if (caption) {
    return <CaptionInspector {...props} caption={caption} />;
  }

  return (
    <div className="inspector inspector-empty" aria-label="Inspector">
      <p className="inspector-lead">No block selected. Click a block on the timeline to edit it, or click empty timeline space to clear the selection.</p>
      <CreateAtPlayhead {...props} />
      <dl className="shortcut-list">
        <dt>Space</dt><dd>Play / pause</dd>
        <dt>← →</dt><dd>Seek 1 s (Shift: 5 s)</dd>
        <dt>+ −</dt><dd>Zoom the timeline</dd>
        <dt>Escape</dt><dd>Clear the selection</dd>
        <dt>Delete</dt><dd>Remove selected zoom or caption</dd>
        <dt>Ctrl S</dt><dd>Save</dd>
      </dl>
    </div>
  );
}

function CaptionInspector(props: Props & { caption: TimelineAnnotation }) {
  const { caption, disabled, timeline } = props;
  const [shared, setShared] = useState({ fontSize: caption.fontSize, foreground: caption.foreground.slice(0, 7), background: caption.background.slice(0, 7), opacity: colorOpacityPercent(caption.background) });
  const update = (patch: Partial<TimelineAnnotation>) => props.onUpdateCaption(caption.id, patch);
  const index = timeline.annotations.findIndex((item) => item.id === caption.id);
  return (
    <div className="inspector" aria-label="Caption properties">
      <CreateAtPlayhead {...props} />
      <header className="inspector-header">
        <span className="inspector-kind caption">Caption {index + 1}</span>
        <span className="inspector-origin">{caption.origin === "ai" ? "Generated from a step" : "Added by you"}</span>
      </header>
      <label className="inspector-field">
        <span>Text</span>
        <textarea aria-label="Caption text" value={caption.text} maxLength={500} rows={3} disabled={disabled}
          dir={caption.direction} onChange={(event) => update({ text: event.target.value })} />
      </label>
      <TimingFields startMs={caption.startMs} endMs={caption.endMs} durationMs={props.durationMs} disabled={disabled} onChange={update} />
      <div className="inspector-row">
        <NumberField label="Size" suffix="px" value={caption.fontSize} min={12} max={72} step={1} disabled={disabled}
          onCommit={(value) => update({ fontSize: Math.round(value) })} />
        <label className="inspector-field">
          <span>Alignment</span>
          <select aria-label="Caption alignment" value={caption.alignment} disabled={disabled}
            onChange={(event) => {
              const alignment = event.target.value as TimelineAnnotation["alignment"];
              // Keep the caption inside the frame when switching anchors (same rule as save validation).
              const x = alignment === "center"
                ? clamp(caption.x, caption.maxWidth / 2, 1 - caption.maxWidth / 2)
                : clamp(caption.x, 0, 1 - caption.maxWidth);
              update({ alignment, x: Math.round(x * 1000) / 1000 });
            }}>
            <option value="center">Center</option><option value="left">Left</option><option value="right">Right</option>
          </select>
        </label>
      </div>
      <div className="inspector-row">
        <label className="inspector-field color">
          <span>Text color</span>
          <input type="color" aria-label="Caption text color" value={caption.foreground.slice(0, 7)} disabled={disabled}
            onChange={(event) => update({ foreground: event.target.value })} />
        </label>
        <label className="inspector-field color">
          <span>Background</span>
          <input type="color" aria-label="Caption background color" value={caption.background.slice(0, 7)} disabled={disabled}
            onChange={(event) => update({ background: colorWithOpacity(event.target.value, colorOpacityPercent(caption.background)) })} />
        </label>
      </div>
      <label className="inspector-field">
        <span>Background opacity · {colorOpacityPercent(caption.background)}%</span>
        <input type="range" aria-label="Caption background opacity" min={10} max={100} step={5} disabled={disabled}
          value={colorOpacityPercent(caption.background)}
          onChange={(event) => update({ background: colorWithOpacity(caption.background.slice(0, 7), Number(event.target.value)) })} />
      </label>
      <details className="inspector-more">
        <summary>Position and language</summary>
        <div className="inspector-row">
          <NumberField label="X" suffix="%" value={Math.round(caption.x * 100)} step={1} disabled={disabled}
            min={caption.alignment === "center" ? Math.ceil(caption.maxWidth * 50) : 0}
            max={caption.alignment === "center" ? Math.floor(100 - caption.maxWidth * 50) : Math.floor((1 - caption.maxWidth) * 100)}
            onCommit={(value) => update({ x: value / 100 })} />
          <NumberField label="Y" suffix="%" value={Math.round(caption.y * 100)} min={0} max={99} step={1} disabled={disabled}
            onCommit={(value) => update({ y: value / 100 })} />
          <NumberField label="Width" suffix="%" value={Math.round(caption.maxWidth * 100)} min={10} max={100} step={1} disabled={disabled}
            onCommit={(value) => update({ maxWidth: value / 100 })} />
        </div>
        <div className="inspector-row">
          <label className="inspector-field">
            <span>Language</span>
            <select aria-label="Caption language" value={caption.language} disabled={disabled}
              onChange={(event) => update({ language: event.target.value as TimelineAnnotation["language"] })}>
              <option value="en">English</option><option value="ar">Arabic</option><option value="mixed">Mixed</option>
            </select>
          </label>
          <label className="inspector-field">
            <span>Direction</span>
            <select aria-label="Caption direction" value={caption.direction} disabled={disabled}
              onChange={(event) => update({ direction: event.target.value as TimelineAnnotation["direction"] })}>
              <option value="auto">Automatic</option><option value="rtl">Right to left</option><option value="ltr">Left to right</option>
            </select>
          </label>
        </div>
      </details>
      <details className="inspector-more">
        <summary>Style all {timeline.annotations.length} captions</summary>
        <p className="inspector-note">Applies one size and color set to every caption. Text, timing and position are kept.</p>
        <div className="inspector-row">
          <NumberField label="All captions size" suffix="px" value={shared.fontSize} min={12} max={72} step={1} disabled={disabled}
            onCommit={(value) => setShared({ ...shared, fontSize: Math.round(value) })} />
          <label className="inspector-field color">
            <span>Text</span>
            <input type="color" aria-label="All captions text color" value={shared.foreground} disabled={disabled}
              onChange={(event) => setShared({ ...shared, foreground: event.target.value })} />
          </label>
          <label className="inspector-field color">
            <span>Background</span>
            <input type="color" aria-label="All captions background color" value={shared.background} disabled={disabled}
              onChange={(event) => setShared({ ...shared, background: event.target.value })} />
          </label>
        </div>
        <label className="inspector-field">
          <span>Background opacity · {shared.opacity}%</span>
          <input type="range" aria-label="All captions background opacity" min={10} max={100} step={5} value={shared.opacity} disabled={disabled}
            onChange={(event) => setShared({ ...shared, opacity: Number(event.target.value) })} />
        </label>
        <button type="button" className="secondary-button compact" disabled={disabled}
          onClick={() => props.onApplyCaptionStyleToAll({ fontSize: shared.fontSize, foreground: shared.foreground, background: colorWithOpacity(shared.background, shared.opacity) })}>
          Apply to all captions
        </button>
      </details>
      <button type="button" className="text-button danger-text" disabled={disabled} onClick={props.onRemoveSelected}>Remove caption</button>
    </div>
  );
}
