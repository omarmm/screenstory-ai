# SPEC-001 — Project Management

**Status:** Draft

## Scope
Create, open, save, and reopen local Screenstory projects.

## Requirements
- Every project has a stable identifier and local workspace.
- Project metadata includes name and creation/update timestamps.
- Projects reference recordings, analysis runs, timelines, and exports.
- Missing assets must be reported without silently deleting project metadata.
- Project paths must be validated before file operations.

## Acceptance criteria
- A project can be created and reopened after application restart.
- Project metadata persists.
- Missing media produces a recoverable error.

## Project workspace location

Project creation must use the workspace destination and validation contract defined in [SPEC-004 — Project Storage Location](SPEC-004-project-storage-location.md). A project is a complete self-contained workspace; do not store only the original recording on a separate path while leaving the rest of the project behind.
