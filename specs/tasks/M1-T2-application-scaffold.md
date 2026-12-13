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
- [ ] No broad native capability or unsupported product functionality is exposed.

## Current implementation

Initial source scaffold is committed. Lockfiles and executable verification remain pending because this GitHub-only editing session cannot run pnpm or Cargo to generate authentic lockfiles or claim local build results.

## Next verification steps

1. pnpm install
2. pnpm exec tsc -b --pretty false
3. pnpm test -- --run
4. pnpm build
5. From src-tauri: cargo generate-lockfile, cargo fmt --all -- --check, and cargo test --locked.
6. cargo clippy --locked --all-targets --all-features -- -D warnings
7. From repository root: pnpm exec tauri build --bundles deb.

Commit both generated lockfiles after inspecting the diff. Then run the manual Linux build workflow and record artifact/package dependency evidence before closing M1-T2.
