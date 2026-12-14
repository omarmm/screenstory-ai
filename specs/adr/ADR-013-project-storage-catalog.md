# ADR-013 — Project Storage Catalog

**Status:** Approved
**Date:** 2026-12-13
**Supersedes:** nothing; refines ADR-006 (local-first storage)

## Context

Users need to keep projects on any partition (e.g. `/mnt/data/Screenstory`), and to change that location at any time without losing access to older projects. The first implementation (branch `feat/project-storage-location-v2`) introduced a catalog, but discovery created folders as a side effect, failed as a whole when a single folder was unavailable, and could silently create projects on the root filesystem when a drive was unmounted. See `docs/audits/screenstory-product-audit.md` §4.

## Decision

1. **One catalog** at `$XDG_CONFIG_HOME/screenstory/storage.json` (default `~/.config/screenstory/storage.json`) is the only storage configuration:
   ```json
   {
     "storageRoot": "/mnt/data/Screenstory",
     "projectPaths": { "p1795363329376-47899": "/home/u/Videos/Screenstory/Projects/p1795363329376-47899" },
     "projectNames": { "p1795363329376-47899": "how!" }
   }
   ```
   - `storageRoot`: the folder where **new** projects are created. Default: `~/Videos/Screenstory/Projects`.
   - `projectPaths`: the real folder of every project Screenstory knows about. **A registered path is authoritative for its id.**
   - `projectNames`: a display-name cache, used only to show projects whose folder is temporarily unavailable. Optional, defaults to empty (backwards compatible).
2. **Changing `storageRoot` changes only where new projects go.** It never moves, copies, deletes or re-registers existing projects.
3. **Discovery is read-only.** The project list is the union of:
   - registered projects (shown as *unavailable* when their folder is missing),
   - project folders found directly inside the default root, the built-in home folder location, and the parent folder of every registered project.

   Missing or unreadable folders are skipped. Discovery never creates folders. Newly found projects are registered in a single catalog write.
4. **Project creation requires an existing storage folder**, except the built-in home-folder default, which is created on first use. An unmounted or deleted custom folder produces a clear error instead of a silent fallback.
5. **Catalog read-modify-write is serialized** by a process-wide lock and committed atomically (temp file + rename).
6. **Unavailable projects are never removed automatically.** The user may "Remove from list", which deletes the catalog entry only, never files. Deleting a project still requires an available folder whose name and metadata both match the id.
7. **Opening a project authorizes its folder for media playback** (asset protocol), in addition to the roots authorized at startup.

## Consequences

- A project folder is self-contained, so backups and manual moves (while the app is closed) work. A moved folder is rediscovered if it lands in a known location; otherwise it shows as unavailable until it is moved back.
- There is no automatic migration. A future "Move project" feature must be explicit and user-confirmed: copy, verify, re-register, and only then offer to delete the source.
- A corrupt `storage.json` is reported, not auto-repaired, because auto-repair would be a silent fallback.

## Alternatives considered

| Alternative | Why rejected |
|---|---|
| Global SQLite "library" database | More moving parts than a small JSON map, and a second database to keep consistent with per-project databases. |
| Scan-only (no catalog) | Cannot represent projects on unmounted drives; every location must be scanned on every refresh. |
| Move projects when the default changes | Violates the user's explicit data-safety requirement; slow and failure-prone across partitions. |
| Symlink new root into the legacy folder | Hidden behavior, breaks on non-POSIX filesystems, confusing to users. |
