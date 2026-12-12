# SPEC-004 — Project Storage Location

**Status:** Approved for implementation planning  
**Platform scope:** Linux first (Linux Mint target baseline)  
**Parent specifications:** PRD-001, ARCH-001, SPEC-001  
**Decision record:** ADR-013

## 1. Purpose

Allow users to choose where complete Screenstory project workspaces are created so large recordings and project assets can live on a different mounted partition instead of consuming space on the operating-system partition.

This is a project-workspace location feature, not a recording-file-only setting.

## 2. Scope

- A user-configurable default parent directory for newly created projects.
- A native folder picker exposed through a narrowly scoped Tauri capability/command.
- Complete project workspaces stored under the selected parent directory.
- Validation before project creation and before writes that depend on the workspace.
- Clear recovery behavior when a selected mount becomes unavailable.
- Existing projects remain at their current paths unless the user explicitly moves them in a separately specified future operation.

Windows and macOS support remain deferred. The design must isolate platform-specific path selection and mount checks behind native services so future platform support does not require changing project-domain semantics.

## 3. User experience

1. Settings displays the current **Default Project Location**.
2. The user chooses **Browse** to select a directory using the native folder picker.
3. The application validates that the directory exists (or can be created with explicit user confirmation), is a directory, is writable, and has sufficient available space for the operation where this can be determined.
4. The user can apply the selected location as the default for newly created projects.
5. New projects are created as complete workspaces under that parent directory.
6. The project-creation flow shows the resolved destination before creation.
7. Changing the default affects future projects only. It does not relocate, rename, or delete existing projects.

The application must clearly distinguish the configured default parent directory from an individual project's actual workspace path.

## 4. Project workspace contract

Each project remains self-contained:

```text
<selected-parent>/
  <project-folder>/
    project.json
    database.sqlite
    recordings/
      original.mkv
    analysis/
      frames/
      analysis.json
      extraction-manifest.json
    timeline/
      timeline.json
    assets/
    exports/
```

- Large media and generated assets are stored on the selected filesystem, not inside SQLite.
- SQLite stores structured metadata and references; it must not store large video blobs.
- Paths for files inside a project should be project-relative wherever practical, preserving workspace portability when the complete project folder is moved while the application is closed.
- The project root is the boundary for project-owned files. Writes must not escape it through untrusted relative paths or symlink traversal.
- The app-level preference stores the selected default parent directory separately from project data.
- The project metadata records the workspace identity/version and enough information to reopen the project from its actual location.

## 5. Functional requirements

- **FR-004-01:** User can select a default parent directory using a native folder picker.
- **FR-004-02:** User can change the default parent directory at any time.
- **FR-004-03:** New projects use the selected default unless the project-creation flow explicitly allows a one-time destination choice.
- **FR-004-04:** The complete project workspace is created under the destination, including source recording, SQLite database, analysis data, timeline, assets, and exports.
- **FR-004-05:** Before creation, validate path existence/type, write access, mount availability, and available disk space where supported.
- **FR-004-06:** If the destination is unavailable or unwritable, block project creation and show an actionable error. Never silently fall back to the OS partition, home directory, or another location.
- **FR-004-07:** If a project's backing filesystem becomes unavailable, preserve project metadata and report the missing/unavailable workspace. Do not silently recreate project files elsewhere.
- **FR-004-08:** Changing the default location must not move or delete existing projects.
- **FR-004-09:** A failed project initialization must not leave a project that appears valid. Use staged creation and cleanup/recovery semantics.
- **FR-004-10:** Reopening a project must work from its actual workspace path, independent of the current default location.

## 6. Native boundary and security

- The frontend requests folder selection through a narrowly scoped Tauri command/plugin capability.
- Rust owns path validation, canonicalization, mount/write checks, project directory creation, and filesystem operations.
- Do not expose arbitrary filesystem access or shell execution to the frontend.
- Treat paths returned by the UI as untrusted input and validate them again in Rust.
- Prevent path traversal and writes outside the project root.
- Do not request elevated privileges or invoke package-manager/mount operations.
- Avoid logging sensitive absolute paths unnecessarily.

The implementation may use the Tauri dialog plugin or an equivalent supported native folder picker, subject to dependency and capability review in the implementation task.

## 7. Failure and recovery behavior

- Canceling the folder picker leaves the current setting unchanged.
- An unavailable mount, read-only filesystem, permission failure, invalid path, or insufficient space blocks creation with a typed error.
- The app must not silently switch to a fallback directory.
- If the mount disappears during recording or project writes, stop or fail the affected operation safely, preserve recoverable data where possible, and surface a clear error. Exact recording interruption/recovery behavior must be coordinated with SPEC-003 before implementation.
- Do not delete or move user data as an automatic recovery action.

## 8. Acceptance criteria

1. User can choose a directory on a separate mounted Linux partition.
2. The chosen location persists across application restarts.
3. A newly created project places all project-owned files under the chosen parent directory.
4. A project can be closed and reopened from its actual workspace.
5. Changing the default does not alter the location or contents of existing projects.
6. An unavailable, read-only, or unwritable destination blocks creation with a clear error.
7. The application never silently falls back to the OS partition.
8. Project-internal references remain valid when the entire project folder is moved while the app is closed, subject to the documented project format contract.
9. Frontend code cannot use the feature to read or write arbitrary filesystem paths outside the authorized project operations.
10. Automated tests cover path validation, mount-unavailable behavior, creation rollback, persistence of the preference, and project reopen behavior.

## 9. Out of scope

- Windows/macOS implementation.
- Cloud or network project storage guarantees.
- Automatic migration of existing projects.
- Moving an existing project while the application is open.
- Per-recording storage overrides.
- Automatic mount/unmount or privilege escalation.
- Automatic cleanup of old projects or recordings.

## 10. Implementation handoff

Implementation must be broken into tasks after the current project-management and persistence contracts are reviewed. The task must define preference schema, native picker dependency/capabilities, Rust path-validation API, project initialization transaction, error codes, and tests. No implementation is authorized solely by this specification update.
