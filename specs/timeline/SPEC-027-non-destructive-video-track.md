# SPEC-027 — Non-destructive video track (trim, split, delete, ripple delete)

**Status:** Implemented (frontend + Rust schema v3 + FFmpeg export)
**Branch:** `feat/project-storage-location-v2`
**Extends:** SPEC-026 (video-first editor workspace), SPEC-020/SPEC-021 (steps, zooms), SPEC-022 (preview/export parity).
SPEC-026 §7/§8 are superseded by §6 and §5 of this spec where they conflict.

## 1. Goal

Users can trim, split, delete and ripple-delete *footage* from the timeline —
without ever modifying, moving or re-encoding the original recording. The
resulting edited programme is exactly what the preview plays and what FFmpeg
exports.

## 2. Edit model (schema v3)

A timeline is schema **v3**. In addition to steps, zooms and annotations it stores:

| Field | Meaning |
|---|---|
| `frameRateNum` / `frameRateDen` | The source frame rate as an exact reduced rational (e.g. `30000/1001`), probed from the recording with FFprobe `avg_frame_rate`. Never a float. |
| `videoTrack` | Ordered list of video-track items in **edited** order. |

Each item is one of:

```jsonc
{ "kind": "clip", "id": "clip-1",   "sourceInFrame": 0,   "sourceOutFrame": 360 }
{ "kind": "gap",  "id": "clip-2-gap", "durationFrames": 90 }
```

- A **clip** shows source frames `[sourceInFrame, sourceOutFrame)` (end exclusive).
- A **gap** shows `durationFrames` of black video and silence. It is the explicit
  result of a plain (non-ripple) delete, so later footage keeps its timing.
- IDs are stable and unique within the track. Splitting keeps the left clip's ID;
  the right clip gets `<id>-b` (then `-b-2`, … if needed).
- The track must contain at least one clip. The last remaining clip cannot be
  deleted. Adjacent gaps are collapsed into one.

The model lives in `apps/desktop/src/editor/videoEdit.ts` (frontend) and
`timeline::VideoTrackItem` in `apps/desktop/src-tauri/src/timeline.rs` (Rust).
These two implementations must stay in sync; both are covered by tests.

### Source time vs. edited time

These are different clocks and are never conflated:

- **Source frame** indexes the immutable recording: `0 .. ceil(sourceDurationMs · fps)`.
- **Edited frame** indexes the concatenation of track items: clips contribute
  `sourceOutFrame − sourceInFrame` frames, gaps contribute `durationFrames`.
- **Edited milliseconds** = `editedFrame · 1000 · frameRateDen / frameRateNum`,
  rounded once. Steps, zooms and captions are stored in edited milliseconds
  (the same values the preview and the exporter consume).
- `editedFrameToSource` / `sourceFrameToEdited` (and their millisecond variants)
  in `videoEdit.ts` are the only sanctioned conversions. A source frame that was
  cut away has **no** edited position (`null`), and a gap has no source frame.

Because cuts are integer frame indices, a split/trim is exact at any frame rate:
no millisecond rounding can move a cut by a frame, and the same decisions replay
identically in FFmpeg (`trim=start_frame=…:end_frame=…`).

## 3. Operations

| Operation | UI | Effect on the track | Effect on duration |
|---|---|---|---|
| Trim start/end | Drag a clip's left/right edge on the Video track (8 px handles). The drag snaps to whole frames; the Inspector and the track label show the exact source frames (`00:01.0 · f30`). | Moves `sourceInFrame`/`sourceOutFrame`, clamped to ≥1 frame and to the recording bounds. | Changes. |
| Split | Toolbar **Split**, Inspector **Split at playhead**, context menu **Split here**, or **Ctrl+B**. | One clip becomes two clips sharing the split source frame. Refused in a gap or exactly on a cut. | Unchanged. |
| Delete | Toolbar/Inspector/context-menu **Delete**, or Delete key. | A clip is replaced by a gap of identical frame length; adjacent gaps merge. Deleting a gap closes it. | Unchanged. |
| Ripple delete | Toolbar/Inspector/context-menu **Ripple delete**. | The item is removed; later items shift earlier in edited time. | Shortens by the item's length. |
| Undo / Redo | Toolbar buttons, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y. | Replays whole-timeline snapshots (60 deep, 650 ms coalescing for drags). Undoing back to the saved state does **not** wipe the redo stack. | — |
| Remove all gaps | `removeAllGaps` in `videoEdit.ts` (not currently bound to a button). | Drops every gap, keeping clip order. | Shortens. |

The source recording file is never written to by any operation. Only the
timeline JSON snapshot changes, and only on **Save** (existing revision flow).

### Preview behaviour

The editor's clock is edited time. The `<video>` element is seeked to the mapped
source time inside the current clip; playback runs a wall-clock edited timeline
so cuts, gaps and ripples are honoured: over a gap the preview pauses the source
and shows the “Removed footage” overlay, and when footage resumes it jumps to
the next clip's source range. The preview toolbar shows `source f<N>` for the
frame under the playhead. Seeking to the very end maps to the last clip's
source-out instant (or stays “in gap” if the programme ends with a gap).
Filmstrip thumbnails are drawn only inside the clip windows that still contain
them, at their edited positions — removed frames are never shown on the track.

New zooms/captions created at the playhead or via the context menu are snapped
into the clip under (or after) the clicked time, so they never start on a gap.

## 4. Remapping steps, zooms and captions

Every video-track mutation goes through `remapTimelineContent(previous, next)`.
Elements are **not** shifted by a global offset. Instead each element is first
converted to the *source interval* it describes, then intersected with the clips
that survive in the new track:

- Footage before the element is removed → the element shifts earlier.
- Footage at either edge is removed → the element is trimmed to what survives.
- Footage in the middle is removed → the element keeps its **largest surviving
  piece** only. It never becomes a range that silently jumps over the cut and
  describes different footage at its end than at its start.
- All of the element's footage is gone → the element is dropped.
- An element that starts inside a gap has no source anchor and is dropped
  rather than attached to unrelated footage.

Pieces that stay contiguous across a split (adjacent clips with touching source
ranges) are merged first, so splitting never changes any element.

After remapping:

- **Steps** are re-sorted and re-packed so they never overlap. If every step's
  footage was deleted, one manual step is synthesised over the first surviving
  clip so the schema invariant “at least one step” always holds.
- **Zooms:** if trimming makes two *active* zooms overlap, the earlier one is
  kept and the later one is dropped (pending/rejected suggestions are unaffected
  by the overlap rule but are still remapped/dropped by the same source rule).
- **Captions** are shifted/trimmed/dropped by the same rule.
- Every stored element therefore always describes footage that exists in the
  edited programme — an element can never point at the wrong footage.

## 5. Persistence and migration

- New timelines are created as schema v3 with `frameRateNum/Den` probed from the
  source recording and a single full-length clip `[0, sourceFrameCount)`.
- The `timelines` table writes `schema_version = 3` on create and on save.
- **v1 → v3** and **v2 → v3** migration happens in memory on load
  (`migrate_timeline` in `timeline.rs`): v1 first gains the v2 defaults
  (`transitionDurationMs`, empty `annotations`), then the timeline gains the
  probed frame rate and one full-length clip. A no-video-track timeline is
  exactly “show the whole recording”, so the migration is lossless and does not
  change any existing step/zoom/caption timing. The migrated snapshot is
  written back through the existing auto-caption/revision path on load.
- The frontend also normalises in memory (`withVideoTrack`) so older snapshots
  and fixtures open in the editor; nothing is persisted until the user saves.
- Migration never touches the recording file. Re-running it is a no-op.

Validation (`validate_timeline`) enforces for v3:

- frame rate is a finite rational in 1–120 fps;
- every clip has unique non-empty IDs, `sourceIn < sourceOut ≤ sourceFrameCount`;
- every gap has `1 ≤ durationFrames ≤ sourceFrameCount`;
- at least one clip exists; total edited frames ≤ 8× the source;
- steps, zooms and annotations end within the **edited** duration (not the
  source duration), in addition to all pre-existing rules.

## 6. Export parity (FFmpeg)

`render.rs::program_filter_graph` builds one filter graph from the same track:

1. Each clip is cut from the single immutable source input by frame index:
   `[0:v]trim=start_frame=IN:end_frame=OUT,setpts=PTS-STARTPTS,fps=<num>/<den>,…`
   Audio is cut over the matching frame range converted to seconds with the
   same rational (`atrim` + `asetpts`), resampled/normalised to 48 kHz stereo.
2. Each gap becomes `color=c=black:s=WxH:r=<num>/<den>` video plus `anullsrc`
   silence of the same duration.
3. All segments are `concat`enated in track order (`v=1`, `a=1` when the source
   has audio; `a=0` mapped only when it does not).
4. Zoom (`zoompan`, on output frame numbers) and captions (ASS) are applied
   **after** concatenation, i.e. on edited time — byte-for-byte the same timing
   model as the preview.

Progress, the disk-space estimate, the exported-duration check and the stored
run duration all use the **edited** duration. Output validation allows a
tolerance of `clamp(2% of expected, 0.05s, 0.75s)` against the edited length.
The render plan (schema v2) records every segment with its edited and source
frame ranges so an export can be audited after the fact.

Re-encoding is always full decode + libx264: cuts are frame-exact regardless of
source keyframes (no stream-copy/keyframe snapping is involved), at the cost of
encode time. Audio is re-encoded to AAC, so cuts have no clicks beyond the
single-sample join inherent in `concat`.

## 7. Keyboard shortcuts (additions to SPEC-026 §7)

| Key | Action |
|---|---|
| Ctrl+B | Split the clip under the playhead |
| Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | Undo / redo |
| Delete / Backspace | Delete selected clip/gap/zoom/caption (a clip becomes a gap; use Ripple delete to close it) |

## 8. Limitations

- Trimming a clip edge can only move within the source recording; it cannot
  extend into a neighbouring clip's footage (delete the neighbour/gap first, or
  trim from the other side). This keeps every source frame owned by at most one
  clip at a time in normal editing.
- Variable-frame-rate sources: the track stores one constant rational frame
  rate (`avg_frame_rate`). Sources whose instantaneous rate varies widely may
  drift by a frame at cuts; constant-frame-rate screen recordings (the target
  input) are exact.
- The last partial frame: `sourceFrameCount` rounds up, so a full-length clip
  may nominally end one frame past the last decoded frame; FFmpeg simply stops
  at the last frame it can decode. The export-duration tolerance covers this.
- “Remove all gaps” exists in the model (`removeAllGaps`) but has no button yet.
- There is no marker type in the schema, so the context menu intentionally
  offers no “Add Marker” action.
