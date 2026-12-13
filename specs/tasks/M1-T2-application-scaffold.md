# M1-T2 — Tauri Application Scaffold

**Status:** In Progress  
**Parent specification:** SPEC-017  
**Architecture decisions:** ADR-001, ADR-010  
**Base commit:** a6a58074e3c6f3166f0c0d129cd586ea385558f6  
**Branch:** feat/project-storage-location

## Scope

Establish the smallest production-shaped Tauri v2 + React + TypeScript + Rust application scaffold.

Included: pnpm-managed React + TypeScript frontend, Vite, Vitest + React Testing Library, Tauri v2 Rust entry point, Debian bundle configuration, truthful welcome screen, and no speculative native plugins or broad capabilities.

## Out of scope

- Typed application commands and normalized error contract (M1-T3).
- Dependency readiness and package installation (M1-T4).
- Final empty-state dashboard and dependency status UI (M1-T5).
- Project creation, storage location, recording, AI, timeline, preview, and export.

## Acceptance criteria

- [ ] Frontend dependencies reproducibly locked in pnpm-lock.yaml.
- [ ] Rust dependencies reproducibly locked in src-tauri/Cargo.lock.
- [ ] Frontend typecheck, tests, and production build pass.
- [ ] Rust formatting, clippy, and tests pass.
- [ ] Tauri app launches on the supported Linux baseline.
- [ ] Debian bundle declares mandatory WebKitGTK 4.1 and GTK runtime dependencies.
- [x] No broad native capability or unsupported product functionality is exposed.

## Current implementation

The source scaffold is committed. The Linux build workflow is now manual-only and performs the following in one run: installs the documented build prerequisites, generates authentic pnpm and Cargo lockfiles, runs frontend and Rust checks, builds the Debian package, verifies its mandatory runtime dependencies, commits the lockfiles to the selected branch only after all checks pass, and uploads the .deb artifact.

No build or test result is claimed until that manual workflow run succeeds. This editing environment has Node.js but no pnpm, Rust/Cargo toolchain, or package-registry network access, so it cannot independently generate the lockfiles or execute the native build.

## Verification

Run the workflow manually from GitHub Actions on branch feat/project-storage-location. A successful run is required before this task can be marked Verified/Closed. Then install and launch the produced .deb on the supported Linux Mint baseline and record the local launch evidence.
