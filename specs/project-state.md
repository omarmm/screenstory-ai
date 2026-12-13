# Project State

**Project:** Screenstory  
**Baseline:** MVP v1.0  
**Status:** M1 specification approved; Tauri foundation prototype authorized.

## Approved product scope

- Linux-first desktop application.
- Full desktop and specific-window recording.
- Optional workflow description.
- Post-recording AI analysis.
- Gemini as the initial AI provider.
- Provider-independent AI contracts.
- Hybrid zoom: AI suggestions plus manual editing.
- Editable timeline.
- Text annotations in Arabic and English.
- MP4 export.
- Local-first project storage.
- Original recording remains immutable.

## Deferred scope

- Ollama implementation.
- Reading project specifications or source repositories.
- Autonomous computer-use agents.
- Live AI monitoring.
- Automatic voice-over.
- Speech transcription.
- Windows/macOS support.
- Cloud project storage.
- PDF export.
- Mandatory Python backend/worker (ADR-010).

## Approved architecture

ADR-001 selects Tauri v2 + React + TypeScript + Rust for the production desktop application. ADR-010 confirms that a Python backend is not required for the MVP. FFmpeg remains the video processing/encoding tool. SQLite + filesystem remain the persistence direction.

The Python/Tkinter recorder remains a prototype and behavioral reference until the Tauri application passes equivalent capture acceptance tests. It is not the production architecture.

## Current milestone

**M1 — Desktop Foundation.**

SPEC-017 is Approved. It defines the Tauri shell, Rust command boundary, least-privilege capabilities, dependency readiness, explicit user-consented feature dependency installation, CI builds, and Debian packaging.

Approved implementation choices:
- pnpm with a committed lockfile for the frontend.
- Vitest + React Testing Library for frontend tests.
- Typed application error codes and safe messages; thiserror for internal Rust error composition.
- Project creation remains in SPEC-001 and is not faked in the M1 empty state.
- Initial x86_64 support baseline: Linux Mint 21.3+ (Ubuntu 22.04 base) and Linux Mint 22.x (Ubuntu 24.04 base), subject to CI/package verification.
- Primary package: .deb. Flatpak is deferred until the .deb path is proven.

## Prototype status

A separate Tauri foundation prototype branch is authorized. It will contain only the initial desktop shell and a minimal typed Rust bridge. It will not claim capture, project creation, AI, or export functionality. CI/build evidence must be reported separately from local-device testing.

The existing Python/Tkinter recorder remains the only demonstrated capture prototype. Its X11 window capture has a fixed-size limitation; the XComposite experiment produced black frames. No second capture prototype has been validated.

## Capture evidence and current direction

- X11 full-display capture: FFmpeg x11grab produced a playable recording in the Linux Mint + Cinnamon + X11 prototype.
- X11 window capture: FFmpeg x11grab -window_id produced a playable recording in the prototype. The current approach uses fixed initial dimensions and does not support resizing the target window during capture.
- XComposite experiment: attempted in the same target environment, but output was black. It is not considered validated or selected as a working implementation.
- The prototype includes refresh/error handling for stale or closed window selections and a larger default UI. These changes are on the prototype branch and still require local confirmation after pull.
- Wayland: XDG Desktop Portal ScreenCast + PipeWire remains the intended direction; validation is pending.
- The prototype is not production-ready and does not prove cross-distribution compatibility.

## Active tasks

- FEAT-001 — Project Storage Location implementation plan: Proposed; implementation blocked on M1-T1 through M1-T3 and approval of SPEC-001/SPEC-003 contracts.
- FEAT-001-T1 through FEAT-001-T6 are decomposed in `specs/tasks/FEAT-001-project-storage-location.md`; none is Ready until its Definition of Ready is met.

- M1-T1 — CI/build baseline: Implementation added (Ubuntu 22.04 prerequisite smoke workflow and build-baseline documentation); CI execution evidence pending. Application compile and .deb verification remain blocked on M1-T2 scaffold.
- M1-T2 — Tauri application scaffold: Blocked on M1-T1 build baseline.
- M1-T3 — Typed Rust bridge and least-privilege capabilities: Blocked on M1-T2.
- M1-T4 — Runtime dependency readiness and user-consented installation: Blocked on M1-T3.
- M1-T5 — Initial empty-state shell: Blocked on M1-T2.
- M1-T6 — Quality and .deb packaging gates: Blocked on M1-T1 through M1-T5.

## M1-T1 build baseline

- Build environment: Ubuntu 22.04 to preserve the oldest approved Linux Mint baseline while using WebKitGTK 4.1.
- CI workflow: `.github/workflows/linux-build.yml`.
- Build policy and prerequisites: `docs/development/linux-build-baseline.md`.
- The environment job verifies the WebKitGTK 4.1 development package. The application job is gated until the frontend manifest, pnpm lockfile, and Rust Tauri manifest exist.
- No production app build or Debian artifact has yet been claimed or verified.

## Dependency policy

- Build-time toolchains and development headers belong in CI, not on end-user machines.
- Mandatory libraries needed before the Tauri window can launch must be declared in package metadata and resolved by the OS package manager during installation.
- Optional/feature runtime dependencies are checked by the app. Missing dependencies trigger a clear user-consent prompt; no package operation or privilege escalation occurs without explicit approval.
- Linux Mint's primary distribution path is a .deb package. The generated package metadata must declare the Tauri runtime libraries it needs.

## Blockers / open questions

- The production X11 window-capture backend is unresolved: current x11grab window capture has a resize limitation; the XComposite experiment produced black output.
- Minimized/off-workspace X11 window behavior must be defined from evidence.
- Wayland portal/PipeWire behavior remains unvalidated on a target compositor.
- FFmpeg runtime package/version policy and required filter/font capabilities must be validated.
- Gemini model selection, API limits, and current pricing must be verified at implementation time.

## Decision policy

No implementation may exceed the approved scope of its parent specification. Each task requires a handoff, acceptance criteria, tests, and recorded verification evidence before closure.

## Approved project storage location decision (2026-12-12)

ADR-013 and SPEC-004 establish a user-selected default parent directory for **complete project workspaces** on Linux. The goal is to let users store recordings and all related project data on another mounted partition rather than filling the OS partition.

- New projects use the configured default parent directory.
- The complete project folder stays self-contained: metadata, SQLite, original recording, analysis, timeline, assets, and exports.
- The selected location is validated before creation.
- An unavailable, read-only, or unwritable destination blocks the operation; no silent fallback to the OS partition is allowed.
- Changing the default affects new projects only. Existing projects are not moved.
- Windows/macOS remain deferred; platform-specific path handling must remain behind native services.

**New specification:** `specs/recording/SPEC-004-project-storage-location.md`  
**New decision:** `specs/adr/ADR-013-project-storage-location.md`

**Implementation status:** Specification approved. Implementation task plan created at `specs/tasks/FEAT-001-project-storage-location.md`. No feature code has been implemented or verified. The feature is blocked on the production Tauri scaffold/native command boundary and approval of the SPEC-001 project-management and SPEC-003 recording-lifecycle contracts.
