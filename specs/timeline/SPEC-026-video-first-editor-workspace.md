# SPEC-026 — Video-first Editor Workspace

**Status:** In progress
**Branch:** `feat/project-storage-location-v2`
**Supersedes:** SPEC-025 §2 (centered stacked-card timeline workspace). SPEC-025 §3 (batch caption appearance) and §4 (themes) remain in force.

## 1. Goal

Make editing feel like a video editor: the user sees the recording, understands what happens at every moment, and edits directly on a timeline. AI accelerates editing; it does not dictate a sequential step workflow.

The workflow is **Record → Analyze → Review → Edit on the timeline → Export**.

## 2. Layout

When a recording's timeline is opened, the editor replaces the project page:

| Region | Content |
|---|---|
| Header | Back to project, recording name, save state, **Save** and **Export MP4** |
| Preview (centre) | Source recording with the active zoom and captions applied as they will be exported; play/pause, current time / duration, fullscreen |
| Side panel (right) | Two tabs: **Inspector** (properties of the selected element) and **Tutorial steps** (documentation editing) |
| Timeline (bottom) | Ruler, playhead, tracks: **Video** (filmstrip), **Steps** (AI keyframes / sections), **Zoom**, **Captions**; timeline zoom in/out |

## 3. Timeline behavior

- Clicking or dragging on the ruler or an empty track area seeks (scrubbing).
- Clicking a segment selects it and seeks to its start. The selected segment is highlighted, and the Inspector shows its properties.
- Dragging a segment body moves it; dragging an edge trims it. Movement is clamped to the recording, to a 100 ms minimum length, and:
  - **Steps:** cannot overlap neighbouring steps (steps must stay ordered and non-overlapping, SPEC-020).
  - **Active zooms** (manual, or accepted AI): cannot overlap other active zooms (SPEC-021).
  - **Pending/rejected AI zooms and captions:** free within the recording.
- Pending AI zoom suggestions are drawn dashed; rejected ones are dimmed.
- The playhead follows playback. The preview and timeline share one time source (the `<video>` element's `currentTime`).
- Timeline zoom: 10–400 px per second; the default fits the whole recording.

## 4. Inspector

| Selection | Editable properties |
|---|---|
| Step | title, description, start, end (seconds) |
| Zoom | start, end, scale, focus point (x, y), transition, accept/reject for AI suggestions, remove |
| Caption | text, start, end, size, colors, opacity, position, max width, alignment, language, direction, remove, apply style to all captions |
| Nothing | add zoom / caption at the playhead, keyboard shortcuts |

Times are shown and edited in seconds with 0.1 s precision. The stored model stays in milliseconds.

## 5. Tutorial steps panel

- A compact, scrollable list: number, title, time range. Clicking a step seeks to it and selects it.
- The selected step's title and description are editable inline.
- Add a step at the playhead; remove a step (a timeline keeps at least one step).
- The documentation workflow lives here and does not take over the main workspace.

## 6. Preview fidelity

The preview mirrors the FFmpeg export:

- **Zoom:** `zoom(t) = 1 + (scale-1) * ramp(t)`, where the ramp rises and falls over `transitionDurationMs` (capped at half the segment). The view centres on the focus point and is clamped to the frame. This is the same as `render.rs::zoompan_expressions`.
- **Captions:** positioned at (`x`, `y`) of the frame, using the same anchor as the ASS `\an` alignment (left = top-left, right = top-right, center = bottom-centre). Font size is scaled from video pixels to preview pixels.

## 7. Keyboard shortcuts (editor only, ignored while typing in a field)

| Key | Action |
|---|---|
| Space / K | Play / pause |
| ← / → | Seek −/+ 1 s (Shift: 5 s) |
| Home / End | Go to start / end |
| Delete / Backspace | Remove selected zoom or caption (steps are removed from the Tutorial panel) |
| Escape | Clear selection |
| + / − | Timeline zoom in / out |
| Ctrl+S | Save |
| Ctrl+B | Split the clip under the playhead (SPEC-027) |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo (SPEC-027) |

## 8. Persistence

Edits are local until **Save** creates a new revision (existing optimistic-concurrency flow). Export requires a saved revision. The non-destructive video track itself is schema v3 — see SPEC-027, which supersedes the original “no schema change” note here.

## 9. Backend additions

- `get_recording_media(recordingId)` returns the absolute source path, width, height, duration and frame rate (FFprobe).
- `get_filmstrip(recordingId)` returns thumbnails at evenly spaced times, generated once with FFmpeg into `<project>/cache/filmstrip/<recordingId>/` and reused. Async: it does not block the UI thread.

## 10. Acceptance criteria

- The source video is visible and playable in the editor. The time display, playhead and selected-segment seek are consistent.
- Zoom and caption segments can be selected, moved and trimmed on the timeline. The edits persist after Save and reload.
- AI steps appear as timeline markers; clicking one seeks the video.
- Tutorial steps remain editable in their own panel.
- Export renders zooms/captions as before, now on edited time after trim/concat (SPEC-027 §6).
