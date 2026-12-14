use std::process::Command;

/// Embed the git commit so every build (dev, release, installed .deb) can identify itself.
/// The version number alone cannot: it is not bumped for every local install.
fn git(args: &[&str]) -> Option<String> {
    let output = Command::new("git").args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8(output.stdout).ok()?.trim().to_string();
    (!value.is_empty()).then_some(value)
}

fn main() {
    let commit = git(&["rev-parse", "--short=9", "HEAD"]).unwrap_or_else(|| "unknown".to_string());
    let dirty = git(&["status", "--porcelain", "--untracked-files=no"]).is_some();
    let branch =
        git(&["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_else(|| "unknown".to_string());
    println!(
        "cargo:rustc-env=SCREENSTORY_GIT_COMMIT={commit}{}",
        if dirty { "-dirty" } else { "" }
    );
    println!("cargo:rustc-env=SCREENSTORY_GIT_BRANCH={branch}");
    // Re-run when HEAD moves or the index changes, so the embedded commit stays accurate.
    for path in ["../../../.git/HEAD", "../../../.git/index"] {
        println!("cargo:rerun-if-changed={path}");
    }
    tauri_build::build()
}
