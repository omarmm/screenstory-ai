# Screenstory — Product, Architecture and UX Audit

**Date:** 2026-12-13
**Branch audited:** `feat/project-storage-location-v2` @ `9559a14`
**Auditor role:** desktop architecture, Tauri/Rust, video-editor UX
**Scope:** installed vs development build, storage architecture, project lifecycle, recording → analysis → editing → export workflow, editor UX, technical debt.

All evidence below was gathered with read-only commands. No project, configuration file or installed package was modified during the audit.

---

## 1. Executive summary

| Area | Verdict | Most important finding |
|---|---|---|
| Installed vs development build | **Root cause found** | The installed `.deb` was built on 2026-11-23 from `d8bb347` (branch `feat/ui-polish-timeline-themes`). The current branch is 15 commits ahead, all of them storage work. Every build reports `0.5.3`, so the app cannot tell builds apart. |
| Storage architecture | **Mostly right model, unsafe edges** | A single catalog (`~/.config/screenstory/storage.json`) is a reasonable source of truth. But project listing *creates* directories on every scanned root, a missing root makes **all** projects disappear, project creation can silently write to the root filesystem when a drive is unmounted, and projects on unavailable drives vanish from the UI. |
| Project lifecycle | Sound core, some gaps | Identity checks before delete are good. Catalog writes are not serialized, and the list command rewrites the catalog once per project on every refresh. |
| Editing UX | **Does not meet the product vision** | The editor has **no preview of the source recording**. "Timeline" is a vertical stack of form cards with millisecond number inputs. AI steps dominate the workspace. SPEC-025 explicitly prescribed this layout. |
| Timeline data model | Good foundation | Steps, zoom segments (with AI approval state) and captions are already timed, validated, versioned and rendered. The model supports a real track-based editor without schema changes. |
| Rendering / export | Good, with one preview gap | Export is deterministic and verified (ffprobe), and it removes partial files. There is no preview of what zoom and captions will look like before export. |
| Frontend architecture | Monolith | `App.tsx` is 1,162 lines with 40+ `useState` hooks. It owns every screen and all business logic. |

---

## 2. Current architecture

```
apps/desktop/
├── src/                      React 19 + TypeScript (Vite)
│   ├── App.tsx               every screen, all state, all invoke() calls (1,162 lines)
│   ├── App.test.tsx          16 integration tests (mocked invoke)
│   └── styles.css            hand-written CSS, dark + light theme (992 lines)
└── src-tauri/src/            Rust (Tauri v2)
    ├── lib.rs                AppState, project lifecycle, recording, dependency installer, command registry (1,610)
    ├── storage.rs            storage catalog (131)
    ├── capture.rs            X11 window/display capture sources (291)
    ├── analysis.rs           frame sampling, Gemini provider, draft validation (1,976)
    ├── timeline.rs           versioned timeline documents, validation (1,216)
    └── render.rs             FFmpeg export: zoompan + ASS captions, verification (1,036)
```

- **Persistence:** one SQLite database per project (`project.sqlite`) plus JSON snapshots for timeline revisions, analysis manifests and drafts. This follows ADR-006 and ADR-007.
- **IPC:** 33 synchronous Tauri commands. Long work (analysis, render, dependency install) runs on spawned threads and the UI polls status every 700–1200 ms.
- **Security:** CSP restricts scripts to `'self'`. The asset protocol is scoped statically to `$HOME/Videos/Screenstory/Projects/**` and dynamically to every known project root at startup and on storage change. The Gemini key lives in the Secret Service keyring. Dependency installation uses a fixed APT allowlist through PolicyKit.

---

## 3. Installed vs development build

### 3.1 Evidence

```bash
$ dpkg -l | grep screenstory
ii  screenstory  0.5.3  amd64  Turn screen recordings into clear tutorials.

$ dpkg -L screenstory            # → /usr/bin/screenstory, /usr/share/applications/Screenstory.desktop, icons

$ grep -h ' install screenstory\| upgrade screenstory' /var/log/dpkg.log*
2026-11-21 20:41:03 install screenstory 0.1.0
2026-11-21 23:13:59 upgrade 0.1.0 → 0.5.0
2026-11-21 23:58:10 upgrade 0.5.0 → 0.5.1
2026-11-22 00:23:48 upgrade 0.5.1 → 0.5.2
2026-11-22 02:08:06 upgrade 0.5.2 → 0.5.3
2026-11-22 02:32:19 upgrade 0.5.3 → 0.5.3     ← same version reinstalled
2026-11-22 02:48:15 upgrade 0.5.3 → 0.5.3
2026-11-22 19:31:30 upgrade 0.5.3 → 0.5.3
2026-11-23 13:38:38 upgrade 0.5.3 → 0.5.3
2026-11-23 13:46:47 upgrade 0.5.3 → 0.5.3     ← last install

$ ls -la --time-style=full-iso /usr/bin/screenstory target/release/bundle/deb/*.deb
2026-11-23 13:46:38  /usr/bin/screenstory                       20,026,608 bytes
2026-11-23 13:46:39  target/release/bundle/deb/Screenstory_0.5.3_amd64.deb

$ git log --format='%h %ad %s' --date=iso d8bb347 -1
d8bb347 2026-11-23 13:41:28  test: use typed enabled matcher for timeline button   ← newest commit before the build

$ git log --oneline --since='2026-11-23 13:46' | wc -l
15                                                                                  ← all feat/fix/test(storage)

# Feature fingerprint: does the binary contain the storage catalog?
/usr/bin/screenstory                    catalog=0 folder-picker=0
target/release/screenstory              catalog=0 folder-picker=0
target/debug/screenstory (2026-12-13)   catalog=1 folder-picker=17
```

The installed binary was built **locally** (its strings reference `/home/omar/.cargo/registry`), not by CI.

### 3.2 Root causes

1. **The installed package is a stale snapshot.** It was built from `d8bb347` on `feat/ui-polish-timeline-themes`. Nothing has been installed since. Running `pnpm tauri dev` rebuilds only `target/debug`; it never touches `/usr/bin/screenstory`.
2. **The version number never changes.** `package.json`, `Cargo.toml` and `tauri.conf.json` have said `0.5.3` through five reinstalls and 15+ later commits. The UI shows `v0.5.3` for every build, so the user cannot tell which code is running.
3. **Work is split across divergent branches.** `feat/ui-fullscreen-tutorial-steps` holds 7 UI commits that are *not* on this branch, and this branch holds 15 storage commits that are not on that one. Which UI you see depends on which branch was checked out when you last ran `tauri dev` or built a `.deb`.
4. **Both builds share user data but read it differently.** Both use the identifier `com.screenstory.desktop`, so they share `~/.config/screenstory/` and the WebKit data in `~/.local/share/com.screenstory.desktop/` (theme preference and localStorage). The installed build **ignores** `storage.json` and only scans `~/Videos/Screenstory/Projects`. A project created by the dev build in a custom folder is therefore **invisible** in the installed app.
5. **Tauri toolchain mismatch (found while verifying).** The uncommitted `Cargo.lock` (written when `tauri-plugin-dialog` was added) silently upgraded the Rust runtime from `tauri 2.12.7` to `2.13.1`, while the CLI stayed at `2.12.6` and the JS API at `2.12.5`. Since 2.13, the runtime plays `asset://` video on Linux through a GStreamer plugin that only a 2.13 CLI installs (`~/.cache/tauri/gstreamer-1.0` in dev, `/usr/lib/Screenstory/gstreamer-1.0` in the `.deb`). With the old CLI, **video previews stay black** and the app logs *"the GStreamer plugin for `asset://` media is not installed yet"*. Fixed by aligning the CLI and API to 2.13 (`package.json` minimums raised; lockfiles updated).
6. **The committed `Cargo.lock` cannot build HEAD.** At `9559a14`, the committed lock does not contain `tauri-plugin-dialog` at all, so a clean `cargo build --locked` of the branch fails. The lockfile changes must be committed with the storage work.
7. **`target/release` is also stale.** It was last built on 2026-11-23, so `cargo tauri build` artifacts cannot be assumed current unless rebuilt.

### 3.3 Authoritative sources of truth

| Concern | Authoritative source | Notes |
|---|---|---|
| App version | `apps/desktop/src-tauri/tauri.conf.json` → `version` (mirrored in `package.json` and `Cargo.toml`) | All three must change together. |
| Build identity | **New:** git commit plus build profile, embedded at compile time | Added in this work and shown in the status bar. |
| Frontend assets | `apps/desktop/dist/`, embedded into the binary at `cargo build --release` | Dev mode serves from Vite at `localhost:1420` instead. |
| Rust backend | The binary at `/usr/bin/screenstory` (installed) or `target/{debug,release}/screenstory` | |
| App configuration | `~/.config/screenstory/storage.json` | Shared by every build. |
| Webview data | `~/.local/share/com.screenstory.desktop/` | Theme only. |
| Project data | Each project folder (see §4.5) | |
| Gemini key | Secret Service keyring | |

### 3.4 Other installed artifacts (not touched)

- `~/screenstory-crash.log`: a panic in `gdk-pixbuf` while building the window icon, from a CI-built binary (`/home/runner/...`). This is historical: no CI binary is currently installed.
- `~/Screenstory-spike`: an old spike workspace.
- `~/.config/screenforge`, `~/.local/share/screenforge`: belong to the separate ScreenForge reference app.
- `apps/desktop/FETCH_HEAD`: an untracked stray file in the repo, probably from a `git fetch` run inside `apps/desktop`. It is harmless, and it was not deleted.

---

## 4. Storage architecture

### 4.1 Current model

```
~/.config/screenstory/storage.json
{
  "storageRoot": "<folder where NEW projects are created>",
  "projectPaths": { "<project-id>": "<absolute project folder>" }
}
```

Discovery (`list_projects`) scans the legacy root `~/Videos/Screenstory/Projects`, the current `storageRoot`, and the **parent folder** of every registered project. Every folder containing `project.sqlite` is registered.

**Assessment:** a single catalog of *default location + project → path* is the right architecture. It is simple, it is the only configuration, and it keeps projects where they were created. Keep it. The defects are in how it is used.

### 4.2 Defects found (not covered by the existing tests)

| # | Severity | Defect | Effect |
|---|---|---|---|
| S1 | **Critical** | `list_projects` calls `fs::create_dir_all` on **every** scanned root, and returns an error if *any* root cannot be created or read. | If an external drive with projects is unmounted, the entire project list fails. The user sees an error and **zero** projects, including the ones in their home folder. If the mount point is writable (e.g. `/mnt/data` owned by the user), Screenstory silently re-creates an empty folder on the root filesystem. |
| S2 | **Critical** | `create_project` calls `fs::create_dir_all(storage_root)`. | If the selected drive is unmounted, new projects are created on whatever filesystem is underneath the mount point. This is exactly the "silent fallback" the requirements forbid. |
| S3 | High | Projects whose folder is temporarily unavailable are not listed. | The project silently disappears from the UI. The catalog entry survives, but the user has no way to know the project still exists. |
| S4 | High | `list_projects` performs one full catalog read + write **per project per refresh**, and catalog read-modify-write is not serialized. | Unnecessary disk writes, and concurrent registrations (list during create) can lose entries. |
| S5 | Medium | If the same project id exists in two folders (e.g. a manual copy), discovery re-registers whichever folder it scanned last. | The catalog entry for a project can flip between copies between refreshes. |
| S6 | Medium | If a drive was unavailable at startup, the asset scope for its root is never added, even after it is mounted. | The video preview and export preview fail to load (blank `<video>`). |
| S7 | Medium | The UI hard-codes `~/Videos/Screenstory/Projects/<id>/analysis/…` in the Gemini diagnostics hint. | Wrong path for any project in a custom location. |
| S8 | Low | The storage settings expose the word "Legacy" and a raw path, and do not show where existing projects actually are. | Confusing for normal users (requirement E). |
| S9 | Low | `storage.rs` reads `HOME`/`XDG_CONFIG_HOME` directly. | Hard to test without mutating process-global environment variables. Tests currently cover only path validation. |

### 4.3 What is already right

- Changing the default location **never** moves, copies or deletes anything. It only rewrites `storageRoot`.
- `delete_project` resolves the folder through the catalog, then verifies the folder name equals the id, that `project.sqlite` exists, and that the metadata id matches. It refuses while recording, rendering or analyzing.
- `validate_storage_root` requires an absolute path and performs a real write probe.
- Catalog writes are atomic (temp file + rename).

### 4.4 Target storage architecture (implemented in this work, see ADR-013)

1. **One catalog** remains the single source of truth: the default folder for new projects, plus every known project's folder (and a cached display name, so unavailable projects can still be shown).
2. **Discovery is read-only.** It never creates folders, and an unreadable or missing folder is skipped, not fatal.
3. **Registered projects whose folder is missing are listed as "unavailable"**, with their last known location. They are never removed automatically. The user can remove the entry from the list, which deletes no files.
4. **Project creation never creates the storage folder implicitly**, except for the built-in default under the user's home folder. If the selected folder is missing (e.g. unmounted drive), creation fails with a clear message.
5. **Catalog updates are serialized** in-process and written once per refresh, only when something changed.
6. **A registered path wins over a scanned duplicate** with the same id.
7. **Opening a project authorizes its folder for media playback** on demand, so late-mounted drives work.

### 4.5 Project directory structure

```
<storage folder>/                    e.g. ~/Videos/Screenstory/Projects  or  /mnt/data/Screenstory
└── p<millis>-<pid>/                 one folder per project; folder name == project id
    ├── project.sqlite               project metadata, recordings, analysis runs, timeline index, render runs, model settings
    ├── recordings/                  original captures (never modified)  <recording-id>.mp4
    ├── analysis/<run-id>/           sampled frames (frames/*.jpg), manifest.json, draft.json, provider diagnostics
    ├── timeline/<timeline-id>/      immutable revision snapshots: revision-1.json, revision-2.json, …
    ├── assets/                      generated assets (reserved)
    ├── cache/filmstrip/<recording>/ timeline thumbnails (new; disposable, regenerated on demand)
    └── exports/                     rendered MP4 tutorials and render plans
```

Everything a project needs lives inside its own folder. A project folder can be backed up, or moved by the user while Screenstory is closed, and re-discovered, as long as it is placed in a known storage location.

### 4.6 Migration

No data migration is needed. The new catalog field (`projectNames`) is optional and defaults to empty, so older catalogs load unchanged. Moving projects between drives is **not** implemented. If it is ever added, it should be an explicit "Move project…" action: copy, verify checksums, re-register, and only then offer to remove the original.

---

## 5. Project lifecycle and workflow trace

```
create_project ─► <root>/<id>/{recordings,analysis,timeline,assets,exports} + project.sqlite ─► catalog.register
open_project   ─► catalog.resolve(id) ─► verify metadata id ─► recover interrupted renders ─► active_project
start_recording─► ffmpeg x11grab → recordings/<id>.mp4 (stdin-controlled) ─► stop: finalize + probe duration
start_analysis ─► sample ≤30 JPEG frames → analysis/<run>/frames ─► awaiting_cloud_consent
send_to_gemini ─► frames + optional text → Gemini (fallback on 5xx) ─► validated draft.json
create_timeline_from_draft ─► timeline/<tid>/revision-1.json (steps, zoom suggestions, auto captions)
save_timeline  ─► optimistic concurrency on revision ─► revision-N.json
start_render   ─► render plan + ASS file → ffmpeg zoompan + ass → exports/*.mp4 → ffprobe verification
delete_project ─► identity checks ─► remove folder ─► catalog.unregister
```

Lifecycle findings:

- **L1:** Analysis and render polling happen in `App` regardless of which screen is visible. This works, but it ties UI state to transient runs: after switching projects, an in-flight analysis status is lost from view (the backend keeps it).
- **L2:** Most commands are synchronous and run on the main thread. That is fine for quick SQLite and file operations; long FFmpeg work (analysis, render) already runs on worker threads. **The new editor commands that call FFprobe/FFmpeg are `async` and use `spawn_blocking`.**
- **L3:** The Arabic detection regex in `App.tsx` was double-escaped (`/[\\u0600-…]/`). It matched backslashes, digits and the letter "u" instead of Arabic letters, so the Arabic-shaping dependency check triggered for almost any caption. (Fixed.)

---

## 6. UX audit

### 6.1 Problems

| # | Problem | Evidence |
|---|---|---|
| U1 | **No source-video preview while editing.** You edit a video without seeing it. | The only `<video>` element in the app renders the finished export. |
| U2 | The "timeline" is a vertical list of forms. Every step, zoom and caption is a full card with 6–12 inputs, which scales to hundreds of inputs. | SPEC-025 §2 ("vertically stacked in clear cards"). |
| U3 | Times are entered as raw milliseconds in number fields. | `Start (ms)`, `End (ms)` inputs. |
| U4 | Zoom regions are four numbers (X, Y, Width, Height), with no visual feedback. | |
| U5 | AI steps are shown twice: as a read-only draft list in the analysis card, then again as editable cards. | |
| U6 | The project page stacks AI provider settings, the analysis card, the editor, the recording studio and the recordings library in one long scroll. The editor appears *above* the recording controls. | |
| U7 | Technical labels leak into the UI: "LOCAL DRAFT", "revision 3", "Legacy projects", raw status codes like `extracting frames`, error codes in sentences. | |
| U8 | There is no keyboard support for editing (play/pause, seek, delete, save). | |
| U9 | Destructive confirmations use `window.confirm`. This is acceptable, but it is the only modal pattern in the app. | |

### 6.2 Reference products

- **Walkmark** (documentation-first): its strength is **step-level editing of instructions with a screenshot per step** and a clean document output. Screenstory should keep this, but as a *Tutorial steps* view beside the editor, not as the editor itself.
- **ScreenForge** (video-first): its strength is the **large preview, a time-accurate track timeline, and zoom segments as first-class blocks** you can select, drag and trim. This is the right primary editing surface for Screenstory, because its output is a video.

### 6.3 Target editing workspace (implemented, see SPEC-026)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ ‹ Back   recording-name.mp4          ● Unsaved changes    [Save]  [Export MP4] │
├──────────────────────────────────────────────────────┬────────────────────────┤
│                                                      │ [Inspector] [Tutorial] │
│              LIVE PREVIEW (source video)             │                        │
│        zoom + captions applied as they will export   │  properties of the     │
│                                                      │  selected element      │
│   ▶  00:12.4 / 01:48.0                         ⛶     │                        │
├──────────────────────────────────────────────────────┴────────────────────────┤
│ ─  +   ruler  0s     5s     10s     15s     20s ...            ▼ playhead     │
│ Video     [filmstrip thumbnails ...........................................] │
│ Steps     ◆ Open settings   ◆ Click save    ◆ ...   (AI keyframes / sections) │
│ Zoom      [ 1.5× ]          [ 2.0× suggested ]                                │
│ Captions  [ Open the settings page ]  [ Click save ]                          │
└───────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Technical debt and risks

| # | Area | Item | Priority |
|---|---|---|---|
| T1 | Frontend | `App.tsx` monolith. The editor is extracted in this work; recording, analysis and settings should follow. | P1 |
| T2 | Release | Version is never bumped, and there is no record of what is installed. Build identity is now surfaced; a version policy is documented. | P0 |
| T3 | Rust | `storage.rs` is untestable without env mutation (fixed via injectable paths). | P1 |
| T4 | Rendering | ASS right-aligned captions compute margins as if `x` were the left edge, while `\pos` anchors the right edge. Right-aligned captions may wrap narrower than intended. Documented, not changed, to avoid altering export output. | P2 |
| T5 | Rendering | Zoom scale ignores the region width and height. Only the region centre and `targetScale` affect the output. The new preview mirrors this exactly; the inspector labels the region as the "focus point". | P2 |
| T6 | Repo | `pnpm-lock.yaml` / `Cargo.lock` were never committed after adding the dialog plugin (see §3.2 items 5–6). They must be committed with this branch. The stray `apps/desktop/FETCH_HEAD` should be deleted by the owner. | **P0** |
| T9 | Data | `render_runs.output_path` stores **absolute** paths. A project folder that is moved or copied keeps export-history links to its old location; this was observed when the project was copied into a sandbox. Store paths relative to the project folder (with a read-time fallback for old rows). | P1 |
| T10 | Frontend | In development, React StrictMode mounts effects twice. Any backend command that writes files must tolerate concurrent duplicate calls. Found and fixed in the new filmstrip command; recording and analysis commands are guarded by state checks. | P2 |
| T7 | Branching | `feat/ui-fullscreen-tutorial-steps` diverges (7 commits, step-at-a-time UI) and conflicts with the video-first direction. Its navigation ideas can be reused in the Tutorial panel; do not merge it as-is. | P1 |
| T8 | Specs | README still says "implementation has not started". | P3 |

### Security and data-safety

- **D1** (fixed): silent creation of folders on unmounted drives (S1, S2).
- **D2:** `delete_project` uses `remove_dir_all` after strong identity checks. This is acceptable. A safer future option is moving the folder to the desktop trash (would need a new dependency; not done).
- **D3:** The asset protocol scope is extended to each project root recursively. This is the minimum required for playback. Projects are user-owned folders, so this is acceptable.
- **D4:** `storage.json` corruption makes discovery fail with "The storage settings file is invalid." This is deliberately **not** auto-repaired, because auto-repair would mean silently falling back to the default location.

---

## 8. Prioritized implementation plan

| # | Item | Status in this work |
|---|---|---|
| 1 | Surface build identity (version + commit + debug/release) and document safe build/install | **Done** |
| 2 | Storage: read-only discovery, unavailable projects, no implicit folder creation, serialized catalog, duplicate handling, on-demand asset scope, location in project summary | **Done** |
| 3 | Storage settings copy: where new projects go, where existing projects are, nothing moves | **Done** |
| 4 | Video-first editor: preview, track timeline, filmstrip, AI keyframes, inspector, tutorial panel, shortcuts | **Done**, verified in the running app |
| 5 | Live zoom and caption preview that mirrors the FFmpeg export math | **Done**, export frames compared visually with the preview |
| 5b | Align the Tauri CLI/API/runtime to 2.13 so `asset://` video plays | **Done** |
| 5c | Drag the zoom focus point on the preview | **Done** (dragging the region size is not implemented; the export only uses the centre and the scale) |
| 6 | Split the rest of `App.tsx` (recording studio, analysis, settings) into components | Next |
| 7 | Store export paths relative to the project folder (T9) | Next |
| 8 | Version-bump policy enforcement (CI check that all three version fields match, bump per install) | Next |
| 9 | Real device verification of export on custom-partition projects | Next (manual) |

---

## 9. Verification log (2026-12-13)

Verified against a **copy** of the user's two projects in a sandboxed `HOME`/`XDG_CONFIG_HOME`/`XDG_DATA_HOME` (originals untouched), using `pnpm tauri dev` on X11:

| Check | Result |
|---|---|
| Overview, project list, build identity (`v0.5.3 · 9559a146a-dirty · development build`) | ✔ |
| Storage panel shows where new projects go and where existing ones are | ✔ |
| Editor opens with the source video, thumbnails, step/zoom/caption tracks | ✔ (after aligning Tauri versions and fixing two filmstrip bugs found here) |
| Playback moves the playhead; seeking from a timeline block moves the video | ✔ |
| Selected zoom shows its crop region on the full frame; playing shows the zoomed view | ✔ |
| Dragging a zoom block; the move clamps at the next applied zoom; Save → revision 4 on disk | ✔ |
| Export of revision 4 completes; export frames at 10.3 s / 12 s match the edited timing and the preview crop | ✔ |
| Changing the storage folder through the native folder dialog | Not driven in the GUI (native GTK dialog). Covered by Rust tests that use a second filesystem (`/dev/shm`). |
