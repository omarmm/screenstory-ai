# Git branch reconciliation

**Snapshot:** 13 December 2026, after `git fetch --all --prune`.
**Repository:** `https://github.com/omarmm/screenstory-ai.git` (`origin`).
**Current branch:** `feat/project-storage-location-v2`.
**Current HEAD:** `a35e4c4df837f1063a6415cb0fb750e58f45f22f` (`docs: add storage ADR, editor spec and product audit`).

This document is read-only analysis. No merge, rebase, reset, cherry-pick, push, branch deletion, or branch rewrite was performed.

## 1. Branch inventory

| Ref | Tip | Upstream state | Role |
|---|---|---|---|
| `feat/project-storage-location-v2` (HEAD) | `a35e4c4df837f1063a6415cb0fb750e58f45f22f` | ahead of `origin/...` by 5, behind by 0 | **Authoritative integration branch.** Contains the storage work, build identity, the video-first editor, and the current specs/docs. |
| `origin/feat/project-storage-location-v2` | `9559a146a45fafcce26ce003a8b1fe621e7c725d` | remote tip before the five local commits | Last pushed storage branch tip. |
| `feat/ui-fullscreen-tutorial-steps` | `08041fd992c4f395a6858f743f84b789071e2b6a` | in sync with origin | Experimental one-step-at-a-time UI built on the retired stacked-card editor. |
| `origin/feat/ui-fullscreen-tutorial-steps` | `08041fd992c4f395a6858f743f84b789071e2b6a` | same commit | Remote copy of the experiment. |
| `feat/ui-polish-timeline-themes` | `d8bb34798d994c36c1087cdb2f875765a23628d5` | in sync with origin | Shared ancestor of HEAD and the fullscreen experiment. |
| `origin/feat/ui-polish-timeline-themes` | `d8bb34798d994c36c1087cdb2f875765a23628d5` | same commit | Remote copy. |
| `main` | `5020a792009f9bb876453a5174f280ed3d31f787` | behind `origin/main` by 20 | Stale local baseline; do not use as a base. |
| `origin/main` | `e69430af8089471d708d30b6e072e6ef72aab5ec` | ancestor of HEAD | 232 commits behind HEAD; no unique work missing from HEAD. |
| `fix/ffmpeg-noninteractive-stdin` | `0e993f7d029135d8c4ac42f7af13abad70aad67c` | in sync with origin | Ancestor of HEAD; no unique work missing. |
| `origin/baseline/0.5.3-automatic-captions` | `0e993f7d029135d8c4ac42f7af13abad70aad67c` | same commit | Historical baseline. |
| `origin/feat/project-storage-location` | `eefa4ff4a0b117da1c1f68c52a82853a9b2ec127` | remote only | Early parallel storage scaffold using root `src/` / `src-tauri/`; obsolete layout. |
| `origin/prototype/today-recorder` | `3f48b49d7bf42092de2a387b18a183306723e5f1` | remote only | Python/Tk prototype subset. |
| `origin/prototype/window-capture-xcomposite` | `ddbefd57d2ff6a205c8b7fade05eae2e1f2827fd` | remote only | Most complete Python/Tk prototype. |
| `prototype/tauri-foundation` / `origin/prototype/tauri-foundation` | `ce5d9dea9ef86b4e681459d2390db1a8d7aaeba4` | in sync | Ancestor of HEAD; no missing work. |

### Topology

```text
origin/main e69430a
   └─ ... ─ d8bb347  (feat/ui-polish-timeline-themes, ancestor of HEAD)
              ├─ 9559a14  (origin/feat/project-storage-location-v2)
              │    └─ f461333 → c6a2186 → f9cfd70 → 6c0c3a8 → a35e4c4  (HEAD)
              └─ 712f993 → 597fd02 → 4e05e62 → c2fa08b
                   → 1dc66a8 → e660290 → 08041fd  (feat/ui-fullscreen-tutorial-steps)
```

## 2. Exact comparisons

| Comparison | Command result |
|---|---|
| HEAD vs fullscreen experiment | `git rev-list --left-right --count HEAD...feat/ui-fullscreen-tutorial-steps` → `20  7` |
| Merge base of HEAD and the experiment | `d8bb34798d994c36c1087cdb2f875765a23628d5` |
| Remote storage tip vs HEAD | `git rev-list --left-right --count origin/feat/project-storage-location-v2...HEAD` → `0  5` |
| HEAD vs `origin/main` | `232  0` |
| Local `main` vs `origin/main` | `0  20` |

### Unpushed commits on HEAD

```text
f4613335317a1f8ece787cf1200afc647edf340a  chore(deps): align Tauri packages and refresh lockfiles
c6a2186641f19938cceb2d1a255876b61048303d  feat(storage): make project folders discoverable across locations
f9cfd7082a5e3e75d2663cb058ff17765bfa6331  feat(build): embed git commit and show build identity
6c0c3a8ff45cf3ea16e00ac317ab7a88b8aa64b4  feat(editor): add video-first editor with timeline, preview and inspector
a35e4c4df837f1063a6415cb0fb750e58f45f22f  docs: add storage ADR, editor spec and product audit
```

No other local branch has unpushed commits. `origin/main` has no commits missing from HEAD.

### Files changed versus the shared base `d8bb347`

- Fullscreen experiment: 3 files, +102/−8 — `App.tsx`, `App.test.tsx`, `styles.css`.
- HEAD: 28 files, +4209/−1541 — includes the Rust storage/media work, the `apps/desktop/src/editor/` module, ADR-013, SPEC-025, SPEC-026, and the product audit.

## 3. `feat/ui-fullscreen-tutorial-steps` deep dive

All seven commits exist only on this branch (local and remote tips are identical).

| Commit | Subject | What it does | Integration verdict |
|---|---|---|---|
| `712f993b11e53f61e2efe0fbca89c897da1c8a4e` | `feat(ui): present tutorial steps one at a time` | Adds `activeTimelineStepIndex`, “Step X of Y”, a progress bar, one focused step card, and Previous/Next controls to the old inline editor. | **Concept only.** Reimplement inside `TutorialPanel` if desired; do not cherry-pick. |
| `597fd0285e13a95301ff35bbd0523a11ebabc462` | `fix(ui): give recordings library full width and clarify step layout` | Forces `.project-view` to one column; uses a six-column grid for `.recording-row`; adds focused-step/progress/navigation CSS. | **Best candidate.** Manually port the recordings-layout intent; skip the focused-step CSS unless navigation is added. |
| `4e05e622deccface733073e1072bc75bc04755b0` | `fix(ui): reset tutorial step navigation when opening timeline` | Calls `setActiveTimelineStepIndex(0)` after timeline create/open. | **Skip.** It references a state value that does not exist in HEAD and only matters for the old global index. |
| `c2fa08b8b22259844cc040eaf00c6366283a1050c` | `test(ui): cover sequential tutorial step navigation` | Tests the old “Open timeline” button and “Step title” textbox. | **Adapt, don't cherry-pick.** Current tests use “Open editor” and “Step 1 title”. |
| `1dc66a8a5db3f911d6285c7fa7bc88888af10540` | `test(ui): add stable labels to step navigation controls` | Adds `aria-label="Previous step"` and `"Next step"`. | **Adapt** inside `TutorialPanel` if navigation is implemented. |
| `e6602905f1d71af566e4e7f8fa7fe530a7754ad4` | `feat(ui): add return navigation from focused step editor` | Adds “Back to project” to the old timeline toolbar. | **Already covered.** `EditorWorkspace` has `aria-label="Back to project"` plus unsaved-change confirmation. |
| `08041fd992c4f395a6858f743f84b789071e2b6a` | `feat(ui): make tutorial step editor a focused full-height workspace` | Fixed-position overlay for `.timeline-editor-card`. | **Skip.** Targets a component that HEAD no longer renders and conflicts with the current editor layout. |

### Missing functionality worth considering

1. **Step counter, progress bar, Previous/Next buttons.** Useful inside the existing `TutorialPanel` side panel, but not as a full-height primary workspace.
2. **Full-width recordings library.** The experiment's one-column `.project-view` avoids a narrow recordings card. HEAD now handles this with a 1180 px stack breakpoint, flexible columns, and a container query instead of a permanent one-column override.
3. **Long-filename and action grouping.** HEAD now wraps actions and truncates the filename with a full-name tooltip.

### Compatibility with the current video-first editor

- HEAD no longer contains `.timeline-step-card`, `.timeline-step-list`, or `.timeline-editor-card` in TSX; `EditorWorkspace` replaced the stacked-card editor in `6c0c3a8`.
- `SPEC-026` says AI accelerates editing but does not dictate a sequential step workflow, and the documentation workflow must not take over the main workspace.
- Current `App.test.tsx` explicitly asserts “The step list is a separate panel, not the main workspace.”
- A trial merge conflicts in all three touched files: `App.tsx`, `App.test.tsx`, `styles.css`.
- `git apply --check` against HEAD: `712f993`, `597fd02`, `c2fa08b`, `1dc66a8`, `e660290`, and `08041fd` do not apply. `4e05e62` applies textually but is semantically invalid.
- The experiment's recording grid assumes six row children (including a `saved-label`), while HEAD's row has five before the new `.recording-actions` wrapper. A direct cherry-pick would duplicate or misalign controls.

**Conclusion:** the branch's central idea — a full-height, one-step-at-a-time editor as the primary workspace — is superseded by `SPEC-026`. Only the small UX affordances are compatible, and they should be reimplemented against selection-by-id.

## 4. Other branches

### `origin/feat/project-storage-location` — `eefa4ff`

- 17 unique commits: early storage specification, ADR, task breakdown, Linux build baseline, Tauri scaffold, and CI.
- Code lives in root `src/` and `src-tauri/`, while the current app lives in `apps/desktop/`. Merging would reintroduce a duplicate app layout.
- `SPEC-004`, `FEAT-001`, and the old `ADR-013-project-storage-location` are not in HEAD. Current `ADR-013-project-storage-catalog.md` and the product audit already record the final design. Salvage wording only if documentation traceability is required; note the ADR number collision.
- Its `.github/workflows/linux-build.yml` is superseded by HEAD's `.github/workflows/desktop-ci.yml`.

### `origin/prototype/window-capture-xcomposite` — `ddbefd5`

- 24 unique commits; the most advanced Python/Tk prototype (a 504-line `screenstory.py`, `run.sh`, `README.md`, and `xcomposite_capture.c`).
- HEAD keeps a stale 474-line `prototype/linux-recorder/screenstory.py` but does not carry the other three files.
- Production already implements the important behavior: X11 window enumeration, `ffmpeg -f x11grab -window_id` capture, and closed/minimized/resized-window handling.
- Recommendation: no production integration. Keep as historical reference.

### `origin/prototype/today-recorder` — `3f48b49`

- An earlier subset of the same prototype work; no production relevance.

### Ancestors with no missing changes

`origin/main` `e69430a`, `feat/ui-polish-timeline-themes` `d8bb347`, `fix/ffmpeg-noninteractive-stdin` / `baseline/0.5.3-automatic-captions` `0e993f7`, and `prototype/tauri-foundation` `ce5d9de`.

## 4a. Open pull requests (inspected with `gh` on 13 December 2026)

| PR | Head → base | Head SHA | Draft | GitHub mergeable | Head in current branch? | Verdict |
|---|---|---|---|---|---|---|
| #1 *fix: stabilize FFmpeg export and add professional automatic subtitles* | `fix/ffmpeg-noninteractive-stdin` → `prototype/tauri-foundation` | `0e993f7` | yes | MERGEABLE / CLEAN, 4/4 checks | **Yes**, ancestor of HEAD (26 commits) | Superseded. `-nostdin` and null stdin, Arabic/RTL subtitle direction and caption defaults are all still present in `render.rs`/`timeline.rs` at HEAD. |
| #2 *feat(ui): center the timeline, add global caption styling, and refine dark/light themes* | `feat/ui-polish-timeline-themes` → `baseline/0.5.3-automatic-captions` | `d8bb347` | yes | MERGEABLE / CLEAN, 4/4 checks | **Yes**, ancestor of HEAD (13 commits) | Superseded. The theme toggle survives; global caption styling now lives in the editor inspector ("Style all N captions"). Its centred stacked-card editor was replaced by SPEC-026. |

Neither PR targets `main`, and neither has reviews or comments. Merging either one changes only its base branch (`prototype/tauri-foundation` or `baseline/0.5.3-automatic-captions`); it cannot add anything the current branch is missing. Passing checks prove that each PR builds on its own base, not that it is current. Recommendation: close both as superseded (owner's decision), or leave them as draft history. Do not merge them.

## 5. Recommended integration strategy

1. **Keep `feat/project-storage-location-v2` authoritative at `a35e4c4df837f1063a6415cb0fb750e58f45f22f`.** After review and approval, push the five local commits so the remote matches. Do not rewrite history.
2. **Do not merge `feat/ui-fullscreen-tutorial-steps` at `08041fd`.** It conflicts in every file it touches and its primary layout is superseded.
3. **Keep the recordings-layout fix in HEAD.** This branch now uses a 1180 px stack breakpoint, `minmax(0, …)` columns, flexible `.recording-actions`, long-filename ellipsis with a full-name tooltip, and a card-level container query. This satisfies the intent of `597fd02` without its permanent one-column override.
4. **If step navigation is wanted, reimplement it inside `TutorialPanel`** using the existing selected-step id, with “Step X of Y”, a progress bar, accessible Previous/Next labels, and new tests. Do not add a global `activeTimelineStepIndex`.
5. **Skip `08041fd` and `e660290`.** The overlay conflicts with the editor layout, and “Back to project” already exists.
6. **Leave the experiment branch as an archive at `08041fd`.** No deletion is recommended until the product direction is final and the user explicitly approves.
7. **Do not merge the old storage branch or prototype branches.** Salvage documentation wording only if needed.

## 6. Verification notes

- Working tree before this task's edits had only the known untracked files: `.serena/.gitignore`, `.serena/project.yml`, and the empty `apps/desktop/FETCH_HEAD`.
- `git fetch --all --prune` reported no new remote work beyond the refs listed above.
- All comparisons above are reproducible with read-only `git log`, `git rev-list`, `git merge-base`, `git diff --stat`, and `git for-each-ref` commands.
