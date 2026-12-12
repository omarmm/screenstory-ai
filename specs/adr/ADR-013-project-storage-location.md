# ADR-013 — User-Selected Project Workspace Location

**Status:** Accepted  
**Date:** 2026-12-12  
**Context:** Screenstory projects contain large original recordings and generated assets. Keeping every project under the operating-system partition can exhaust that partition even when another mounted filesystem has available capacity.

## Decision

Screenstory will support a user-configurable default parent directory for newly created project workspaces on the currently supported Linux platform.

The selected directory contains the complete project folder: project metadata, SQLite database, original recording, analysis artifacts, timeline, assets, and exports. The application will not split the recording from the rest of the project as part of this feature.

The selected parent directory is an application preference. Each project is reopened from its actual workspace path. Changing the default affects new projects only and does not move existing projects.

Rust owns path validation and filesystem operations. The UI uses a narrowly scoped native folder picker and does not receive unrestricted filesystem access.

If the selected filesystem is unavailable, read-only, or unwritable, project creation must fail visibly. The application must never silently fall back to the OS partition or another directory.

Project-internal file references should be relative to the project root where practical to preserve portability of a complete project folder.

## Rationale

- Keeps large recordings and project artifacts off a space-constrained system partition.
- Preserves the local-first, self-contained project model.
- Avoids introducing split-storage references and broken media links.
- Keeps native filesystem access inside the Rust boundary.
- Allows future platform-specific folder-picker and mount implementations without changing project-domain semantics.

## Consequences

- Project creation and reopen flows must accept and validate an explicit workspace path.
- App preferences must persist the default parent directory independently of project data.
- Tests must cover unavailable mounts, permission errors, creation rollback, and project portability.
- Existing projects are not migrated automatically.
- Windows/macOS support remains deferred and requires separate platform validation.

## Specification

See [SPEC-004 — Project Storage Location](../recording/SPEC-004-project-storage-location.md).
