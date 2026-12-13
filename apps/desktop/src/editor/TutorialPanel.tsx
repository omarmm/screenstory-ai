import type { TimelineDocument, TimelineStep } from "../types";
import { formatTimecode, stepAt } from "./timelineMath";
import type { Selection } from "./timelineMath";

type Props = {
  timeline: TimelineDocument;
  selection: Selection;
  currentMs: number;
  disabled: boolean;
  onSelectStep: (step: TimelineStep) => void;
  onUpdateStep: (id: string, patch: Partial<TimelineStep>) => void;
  onAddStep: () => void;
  onRemoveStep: (id: string) => void;
};

/** The written tutorial: a compact list of steps. Selecting one seeks the video to it. */
export default function TutorialPanel(props: Props) {
  const { timeline, selection, disabled } = props;
  const playing = stepAt(props.currentMs, timeline.steps);
  return (
    <div className="tutorial-panel" aria-label="Tutorial steps">
      <div className="tutorial-panel-header">
        <p>{timeline.steps.length} {timeline.steps.length === 1 ? "step" : "steps"} · the written instructions for this video</p>
        <button type="button" className="secondary-button compact" onClick={props.onAddStep} disabled={disabled || timeline.steps.length >= 60}
          title="Adds a step at the playhead, splitting the current step if needed">＋ Step at playhead</button>
      </div>
      <ol className="tutorial-step-list">
        {timeline.steps.map((step, index) => {
          const selected = selection?.kind === "step" && selection.id === step.id;
          return (
            <li key={step.id} className={"tutorial-step" + (selected ? " selected" : "") + (playing?.id === step.id ? " playing" : "")}>
              <button type="button" className="tutorial-step-summary" onClick={() => props.onSelectStep(step)} aria-expanded={selected}>
                <span className="tutorial-step-number">{index + 1}</span>
                <span className="tutorial-step-title">{step.title || "Untitled step"}</span>
                <span className="tutorial-step-time">{formatTimecode(step.startMs)}</span>
              </button>
              {selected && (
                <div className="tutorial-step-editor">
                  <input aria-label={"Step " + (index + 1) + " title"} value={step.title} maxLength={160} disabled={disabled}
                    onChange={(event) => props.onUpdateStep(step.id, { title: event.target.value })} />
                  <textarea aria-label={"Step " + (index + 1) + " instruction"} value={step.description} maxLength={1200} rows={4} disabled={disabled}
                    onChange={(event) => props.onUpdateStep(step.id, { description: event.target.value })} />
                  <div className="tutorial-step-meta">
                    <span>{formatTimecode(step.startMs)} – {formatTimecode(step.endMs)}</span>
                    <span>{step.origin === "ai" ? "From AI analysis" : "Added by you"}</span>
                    <button type="button" className="text-button danger-text" disabled={disabled || timeline.steps.length <= 1}
                      onClick={() => props.onRemoveStep(step.id)}>Remove step</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
