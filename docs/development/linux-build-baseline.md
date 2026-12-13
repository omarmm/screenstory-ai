# Linux Build Baseline

**Task:** M1-T1 — CI/build baseline  
**Status:** Implemented baseline; full application build awaits M1-T2 scaffold  
**Platform:** Linux x86_64  
**Distribution baseline:** Ubuntu 22.04 build environment; Linux Mint 21.3+ and 22.x target validation  
**Package:** Debian `.deb`

## Why Ubuntu 22.04

Tauri v2 requires WebKitGTK 4.1 on Linux. The official Tauri Debian distribution guidance identifies Ubuntu 22.04 as a suitable baseline that provides `libwebkit2gtk-4.1-dev` from standard repositories. Building on a newer base can raise the minimum glibc requirement and break compatibility with older target systems. The Linux CI build therefore uses Ubuntu 22.04 rather than `ubuntu-latest`.

This is a build baseline, not a claim that every Linux Mint release has already been tested. Local launch/package verification remains a separate evidence item.

## Build-time packages

Install these in the CI image only:

```sh
sudo apt-get update
sudo apt-get install --no-install-recommends -y \
  build-essential \
  curl \
  file \
  libayatana-appindicator3-dev \
  libssl-dev \
  libwebkit2gtk-4.1-dev \
  libxdo-dev \
  librsvg2-dev \
  patchelf \
  pkg-config \
  xdg-utils
```

These are development/build prerequisites. They must not be confused with the runtime dependencies declared by the generated Debian package.

## Toolchain policy

- Rust: stable channel for the initial foundation build. Once the scaffold and dependency graph exist, pin the exact tested Rust toolchain in the repository's `rust-toolchain.toml`; do not guess a compiler version before resolving the Tauri dependency graph.
- Node.js: Node 22 LTS line in CI. Pin the exact patch version in the scaffold's `package.json` / CI configuration when M1-T2 establishes the frontend package manifest.
- Package manager: pnpm, as approved by SPEC-017. Pin the exact pnpm version in `package.json` using `packageManager` and commit `pnpm-lock.yaml` as part of M1-T2.
- Rust dependencies: commit `Cargo.lock` for the application and use locked builds in CI.
- Frontend dependencies: commit `pnpm-lock.yaml` and install with `pnpm install --frozen-lockfile`.

The exact Rust and pnpm patch versions are deliberately finalized with the scaffold, rather than inventing lockfile/toolchain values before those files exist.

## CI workflow

`.github/workflows/linux-build.yml` validates the Ubuntu 22.04 Tauri build prerequisites on pushes and pull requests to this branch and on manual dispatch.

Until M1-T2 creates the frontend and Rust application manifests, the workflow performs an explicit environment smoke check and reports that application compilation is deferred. It must not report an application build as successful when no application scaffold exists.

Once both `package.json` and `src-tauri/Cargo.toml` exist, the workflow installs the committed pnpm lockfile, builds the frontend, runs Rust formatting/checks, and creates the Debian bundle. The workflow is intentionally Linux-only; Windows/macOS are deferred.

## Debian package policy

- The primary artifact is `.deb`.
- Tauri's Debian bundler declares mandatory runtime dependencies including `libwebkit2gtk-4.1-0` and `libgtk-3-0`.
- Add `libayatana-appindicator3-1` or equivalent tray runtime dependency only if the application actually enables a system tray.
- Verify the generated package metadata with `dpkg-deb -I <package.deb>` in CI.
- Keep compiler, linker, WebKitGTK development headers, and other build-only packages out of end-user package dependencies.
- Build on the oldest supported base that provides WebKitGTK 4.1; do not move to a newer runner without reviewing glibc compatibility.

## Verification status

- [x] Build OS baseline selected and documented.
- [x] Linux build prerequisite list documented.
- [x] CI environment smoke workflow added.
- [ ] Tauri application compile — blocked until M1-T2 scaffold exists.
- [ ] Debian bundle generation and metadata verification — blocked until M1-T2 scaffold exists.
- [ ] Linux Mint 21.3+ and 22.x local package/launch verification — pending target-device evidence.

## References

- Tauri prerequisites: https://tauri.app/start/prerequisites/
- Tauri Debian packaging: https://v2.tauri.app/distribute/debian/
- Tauri GitHub Actions pipeline: https://v2.tauri.app/distribute/pipelines/github/
