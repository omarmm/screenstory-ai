# FEAT-001 — Project Storage Location Implementation Plan

**Status:** Proposed — blocked on desktop foundation and parent-contract approval  
**Parent specification:** SPEC-004  
**Decision:** ADR-013  
**Target platform:** Linux Mint (x86_64)  
**Planning base commit:** f6410e4b1b20a0dc0f32f76383741e8e2cc34504

## 1. Goal

Implement the approved Project Storage Location capability so users can choose a default parent directory on a supported mounted Linux filesystem and keep each complete Screenstory project workspace on that filesystem.

This plan does not authorize bypassing the dependencies below. It decomposes the work into independently verifiable tasks and records contracts that must be finalized before a task enters Ready.

## 2. Current repository baseline

At the planning base commit, the repository contains specifications and the Python/Linux recorder prototype. It does not contain the production Tauri application scaffold, frontend package manifest, or CI build workflow.

M1 desktop-foundation tasks are prerequisites. The project-state file lists M1-T1 through M1-T6, but no production application code is present on this branch.

## 3. Blocking dependencies

- M1-T1 through M1-T3: reproducible build baseline, Tauri application scaffold, and typed Rust command boundary.
- SPEC-001: review and approve project identity, create/open/reopen behavior, workspace identity, and actual-path handling.
- SPEC-003: review and approve behavior when the workspace filesystem disappears during recording or finalization.
- Persistence contract: define app-level preferences independently from project databases and define project metadata schema/version.
- SPEC-015 and SPEC-016: reconcile security and testing requirements with native commands and filesystem tests.

No implementation may assume the Python prototype is the production project-management or persistence implementation.

## 4. Contracts to finalize

### 4.1 Application preference

Define a versioned application-preferences record, separate from each project database, containing at least:
- schema_version
- default_project_parent as an optional native path value

Select the persistence mechanism after inspecting the M1 scaffold and existing settings approach. Do not add a competing preference store.

Picker cancellation or failed validation must leave the previous preference unchanged. The default applies only to future projects.

### 4.2 Native folder picker

Review and select the Tauri v2 dialog integration supported by the scaffold. If using the official dialog plugin:
- Pin a compatible plugin version.
- Register only the required plugin functionality.
- Configure the narrowest capability required by the application window.
- Expose a typed command returning a selected directory or cancellation.
- Do not grant the frontend arbitrary filesystem access.
- Treat the returned path as untrusted and validate it again in Rust.

Cancellation is a normal result and must not mutate settings.

### 4.3 Rust path validation API

Define an application-owned validation service conceptually equivalent to validate_project_parent(path) returning a canonical validated destination or a typed error.

Validation must check:
1. The path exists and resolves to a directory. Creating missing ancestors requires separately specified explicit user confirmation; do not create them implicitly.
2. The destination is writable using a safe non-destructive probe or reliable OS-level check.
3. The backing filesystem is available and not read-only.
4. Available capacity is queried where supported; distinguish unknown capacity from insufficient capacity.
5. Symlink and canonicalization behavior is explicit. Revalidate immediately before creation and dependent writes.
6. Writes cannot escape the authorized project root through traversal or symlink redirection.

Do not use shell commands, privilege escalation, or automatic mounting for validation.

### 4.4 Typed error contract

Define stable frontend-safe error codes for:
- PROJECT_LOCATION_NOT_FOUND
- PROJECT_LOCATION_NOT_DIRECTORY
- PROJECT_LOCATION_READ_ONLY
- PROJECT_LOCATION_NOT_WRITABLE
- PROJECT_LOCATION_MOUNT_UNAVAILABLE
- PROJECT_LOCATION_INSUFFICIENT_SPACE
- PROJECT_LOCATION_INVALID_PATH
- PROJECT_CREATION_ALREADY_EXISTS
- PROJECT_CREATION_INITIALIZATION_FAILED
- PROJECT_WORKSPACE_UNAVAILABLE

Picker cancellation should be represented as a normal optional result, not an error. Do not serialize raw OS errors, stack traces, arbitrary paths, or internal error strings to the ordinary UI.

### 4.5 Project initialization transaction

Project creation receives an explicit validated parent directory and the project identity/name contract from SPEC-001.

Use staged initialization on the same filesystem:
1. Resolve and revalidate the destination immediately before creation.
2. Create a uniquely named application-owned staging directory under the selected parent.
3. Initialize the complete workspace layout and project metadata/database.
4. Flush/close required files and validate the initialized workspace.
5. Atomically rename the staging directory to the final project directory where same-filesystem atomic rename is supported.
6. On failure, clean up only the staging directory created by this attempt; never delete or overwrite a pre-existing user directory.
7. If cleanup fails, retain a recoverable state and report a typed failure.

The final project root contains metadata, SQLite database, recordings, analysis, timeline, assets, and exports as defined by SPEC-004. Large media stays on the filesystem, not in SQLite.

Reopen uses the actual project workspace path and never consults the current default.

### 4.6 Filesystem disappearance during recording

Coordinate with SPEC-003 before implementation. At minimum:
- New writes are not redirected to another filesystem.
- An unavailable workspace is reported; project files are not recreated elsewhere.
- Recording/finalization failure preserves recoverable data where possible.
- No automatic deletion or migration occurs.

## 5. Implementation task breakdown

### FEAT-001-T1 — Preference and workspace contracts

**Status:** Proposed / Blocked  
**Parent:** SPEC-004, SPEC-001  
**Scope:** Finalize app preference schema, project workspace identity/version, actual-path reopen behavior, and folder naming/collision rules.  
**Acceptance criteria:**
- Preference storage is separate from project SQLite.
- Project metadata and workspace format/version are defined.
- Changing the default cannot relocate an existing project.
- Open/reopen uses the actual workspace path.
- Collision behavior never overwrites existing user data.
**Tests:** Preference serialization/versioning, missing/corrupt preference recovery, metadata round-trip, and reopen independent of the current default.

### FEAT-001-T2 — Native directory picker and destination validation

**Status:** Proposed / Blocked on M1-T2 and M1-T3  
**Parent:** SPEC-004, SPEC-017, SPEC-015  
**Scope:** Add the reviewed Tauri dialog integration, narrow capabilities, typed Rust picker command, and Rust destination validation service.  
**Acceptance criteria:**
- User can select a directory on another mounted Linux partition.
- Picker cancellation leaves settings unchanged.
- Rust revalidates every selected path.
- Read-only, unavailable, non-directory, and unwritable destinations return stable safe errors.
- No generic filesystem or shell capability is exposed to React.
**Tests:** Temporary-directory tests with injected filesystem/mount probes, capability review, command validation, and cancellation tests.

### FEAT-001-T3 — Persist and manage default project location

**Status:** Proposed / Blocked on FEAT-001-T1 and FEAT-001-T2  
**Parent:** SPEC-004  
**Scope:** Settings UI to display, browse, validate, and persist the default parent directory.  
**Acceptance criteria:**
- Current default is visible in Settings.
- Browse uses the native picker.
- Applying a destination persists it across restart.
- Failed validation or cancellation does not replace the previous value.
- UI distinguishes the default parent for new projects from the current project's actual path.
**Tests:** Frontend component tests, native command integration tests, and persistence round-trip tests.

### FEAT-001-T4 — Atomic complete-workspace creation

**Status:** Proposed / Blocked on FEAT-001-T1 through FEAT-001-T3 and SPEC-001 approval  
**Parent:** SPEC-004, SPEC-001  
**Scope:** Implement staged creation, complete directory layout, metadata/database initialization, collision handling, rollback, and finalization.  
**Acceptance criteria:**
- All project-owned files are created under the selected parent.
- Staging and final directories are on the same filesystem.
- Failed initialization never leaves a project that appears valid.
- Existing user directories/files are never overwritten or deleted.
- No fallback destination is used.
**Tests:** Success, collision, permission denial, simulated write failure at each initialization stage, rollback failure, and same-filesystem rename behavior.

### FEAT-001-T5 — Reopen, unavailable-mount, and recording integration

**Status:** Proposed / Blocked on FEAT-001-T4 and SPEC-003 approval  
**Parent:** SPEC-004, SPEC-001, SPEC-003  
**Scope:** Open projects by actual workspace path; detect unavailable backing storage; coordinate safe recording interruption/finalization.  
**Acceptance criteria:**
- A project reopens from its actual path even after the default changes.
- Unavailable mounts produce a recoverable, user-visible state.
- No project files are recreated on another partition.
- Recording behavior matches the approved SPEC-003 contract.
**Tests:** Reopen after default change, missing mount, read-only remount, write failure during recording/finalization, and recovery verification.

### FEAT-001-T6 — Portability, regression, and acceptance verification

**Status:** Proposed / Blocked on FEAT-001-T1 through FEAT-001-T5  
**Parent:** SPEC-004, SPEC-016  
**Scope:** Verify project-relative references, workspace portability while closed, regression suite, Linux Mint target behavior, and evidence/documentation.  
**Acceptance criteria:**
- Moving a complete project folder while the app is closed preserves internal references.
- All SPEC-004 acceptance criteria pass.
- Relevant Rust/frontend/integration tests pass.
- No unrelated capture, AI, timeline, or export scope is introduced.
- Verification evidence and project state are recorded.
**Tests:** Automated portability fixture, end-to-end create/close/move/reopen scenario, regression checks, and supported Linux Mint packaging/build verification.

## 6. Out of scope

- Screen capture, AI analysis, timeline editing, rendering, or export.
- Moving existing projects automatically or while open.
- Per-recording storage overrides.
- Cloud/network project storage guarantees.
- Automatic mount/unmount, privilege escalation, or package installation.
- Windows/macOS implementation.
- Splitting recordings from the rest of the project workspace.

## 7. Definition of Ready

A task may move from Proposed/Blocked to Ready only when:
- Parent specifications are approved.
- Required M1 scaffold and command-boundary dependencies exist.
- Preference and workspace contracts are defined.
- API and error contracts are explicit.
- Acceptance criteria are testable.
- Test doubles and verification environment are identified.

## 8. Definition of Done

Follow the SDD workflow: implementation matches approved specifications; relevant and regression tests pass; failure cases are handled; documentation and project-state.md are updated; verification evidence and resulting commit are recorded. Do not merge to main without explicit approval.
