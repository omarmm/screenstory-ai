# Builds, installation and "which Screenstory am I running?"

## Tell builds apart

Every build shows its identity in the top-right corner of the window, for example:

```
v0.5.3 · 9559a14-dirty · development build
```

| Part | Meaning |
|---|---|
| `v0.5.3` | `version` in `apps/desktop/src-tauri/tauri.conf.json` |
| `9559a14` | git commit the binary was built from (`-dirty` = built with uncommitted changes) |
| `development build` | debug build from `pnpm tauri dev`; release builds show no suffix |

Hover over it to see the branch and the executable path (`/usr/bin/screenstory` for the installed package).

To check without opening the app:

```bash
dpkg -l screenstory                         # installed package version
ls -la --time-style=full-iso /usr/bin/screenstory
grep -h 'screenstory' /var/log/dpkg.log* | tail   # install history
```

## Why the installed app looked different (2026-12-13 audit)

- The installed package was built on 2026-11-23 from commit `d8bb347` (branch `feat/ui-polish-timeline-themes`) and never reinstalled since.
- `pnpm tauri dev` never updates `/usr/bin/screenstory`. Only installing a newly built `.deb` does.
- The version stayed `0.5.3` through every reinstall, so nothing in the UI distinguished the builds. The commit is now shown to fix this.
- Both builds share `~/.config/screenstory/storage.json`, but the old installed build ignores it, so projects created in a custom folder by a newer build do not appear in the old installed app.

## Toolchain versions must match

The Tauri CLI (`@tauri-apps/cli`), the JS API (`@tauri-apps/api`) and the Rust crate (`tauri`) must share a minor version. Since Tauri 2.13, the CLI installs a GStreamer plugin (`libgsttauriasset.so`) that the runtime needs to play `asset://` video on Linux:

- `pnpm tauri dev` extracts it to `~/.cache/tauri/gstreamer-1.0/x86_64/`.
- `pnpm tauri build` puts it into the `.deb` under `/usr/lib/Screenstory/gstreamer-1.0/`.

With a 2.12 CLI and a 2.13 runtime, the editor's video preview stays black. Check the versions with:

```bash
cd apps/desktop
pnpm tauri --version                                         # CLI
node -e "console.log(require('@tauri-apps/api/package.json').version)"
grep -A1 '^name = "tauri"$' src-tauri/Cargo.lock             # runtime
```

## Run the development build

```bash
cd ~/Projects/personal/screenstory-ai/apps/desktop
pnpm install
pnpm tauri dev
```

The development build uses your **real** projects and settings. To try it against a throwaway copy instead, point the data folders elsewhere (toolchains keep their real locations):

```bash
SB=/tmp/screenstory-sandbox
mkdir -p $SB/home/Videos/Screenstory/Projects $SB/config $SB/data
cp -a ~/Videos/Screenstory/Projects/p* $SB/home/Videos/Screenstory/Projects/   # optional copy, originals untouched
CARGO_HOME=$HOME/.cargo RUSTUP_HOME=$HOME/.rustup XDG_CACHE_HOME=$HOME/.cache \
HOME=$SB/home XDG_CONFIG_HOME=$SB/config XDG_DATA_HOME=$SB/data pnpm tauri dev
```

## Checks before installing

```bash
cd ~/Projects/personal/screenstory-ai/apps/desktop
pnpm typecheck && pnpm test
(cd src-tauri && cargo test)
```

## Build and install a release safely

Installing replaces only the program files. Projects (`~/Videos/Screenstory/Projects`, or your chosen folder) and settings (`~/.config/screenstory`) are not touched by `dpkg`.

`pnpm tauri build` **overwrites** the previous `.deb` in `target/release/bundle/deb/`. Copy it first if it's the one you have installed.
The package installed at the time of the audit (built 2026-11-23 from commit `d8bb347`) was backed up on 2026-12-13 to `~/screenstory-backups/Screenstory_0.5.3_d8bb347_2026-11-23.deb`.

```bash
cd ~/Projects/personal/screenstory-ai/apps/desktop
pnpm tauri build                                   # → src-tauri/target/release/bundle/deb/Screenstory_<version>_amd64.deb

DEB=src-tauri/target/release/bundle/deb/Screenstory_0.5.3_amd64.deb
dpkg-deb --info "$DEB" | grep -E 'Version|Depends'
dpkg-deb --contents "$DEB" | grep -E 'bin/screenstory|gstreamer'   # the media plugin must be listed

sudo apt install "./$DEB"                          # upgrade in place; data is kept
```

After installing, open Screenstory from the menu and check that the commit in the top-right corner matches `git rev-parse --short=9 HEAD`.

**Roll back:** `sudo apt install --allow-downgrades ~/screenstory-backups/Screenstory_0.5.3_d8bb347_2026-11-23.deb`.

## Version policy (recommended)

Bump `version` in `tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json` together before building any `.deb` you intend to install. `dpkg` then records a real upgrade instead of `0.5.3 → 0.5.3`, and the version alone identifies the build.
