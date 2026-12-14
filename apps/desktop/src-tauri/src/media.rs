//! Source-media information and timeline thumbnails for the editor (SPEC-026 §9).
//!
//! Both commands are async and do their work on a blocking thread so FFprobe/FFmpeg
//! never freeze the UI. Thumbnails are a disposable cache inside the project folder:
//! `<project>/cache/filmstrip/<recording-id>/`.

use crate::{analysis, render, AppError, AppState};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri::State;

const FILMSTRIP_VERSION: u32 = 1;
const THUMBNAIL_HEIGHT: u32 = 72;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingMedia {
    recording_id: String,
    path: String,
    width: u32,
    height: u32,
    duration_ms: u64,
    frame_rate: f64,
    has_audio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FilmstripFrame {
    time_ms: u64,
    path: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FilmstripManifest {
    version: u32,
    source_file_name: String,
    source_size_bytes: u64,
    frames: Vec<FilmstripFrame>,
}

fn active_project(state: &AppState) -> Result<PathBuf, AppError> {
    state
        .active_project
        .lock()
        .map_err(|_| {
            AppError::new(
                "STATE_LOCK_ERROR",
                "Project state is temporarily unavailable.",
            )
        })?
        .clone()
        .ok_or_else(|| {
            AppError::new(
                "NO_ACTIVE_PROJECT",
                "Open a project before editing a recording.",
            )
        })
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| {
            AppError::new(
                "BACKGROUND_TASK_FAILED",
                "A background task stopped unexpectedly. Try again.",
            )
        })?
}

fn safe_cache_name(recording_id: &str) -> Result<&str, AppError> {
    // Recording ids look like "recording-1797156317005.mp4"; dots are allowed, but no
    // leading dot and no "..", so the cache folder can never escape `cache/filmstrip`.
    let valid = !recording_id.is_empty()
        && recording_id.len() <= 128
        && !recording_id.starts_with('.')
        && !recording_id.contains("..")
        && recording_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if valid {
        Ok(recording_id)
    } else {
        Err(AppError::new(
            "INVALID_RECORDING_ID",
            "The selected recording identifier is invalid.",
        ))
    }
}

pub(crate) fn recording_media(
    project_dir: &Path,
    recording_id: &str,
) -> Result<RecordingMedia, AppError> {
    let (_, source) = analysis::resolve_recording(project_dir, recording_id)?;
    let info = render::probe_video(&source)?;
    Ok(RecordingMedia {
        recording_id: recording_id.to_string(),
        path: source.to_string_lossy().into_owned(),
        width: info.width,
        height: info.height,
        duration_ms: (info.duration_seconds * 1000.0).round() as u64,
        frame_rate: render::parse_frame_rate(&info.frame_rate).unwrap_or(30.0),
        has_audio: info.audio_present,
    })
}

/// Number of thumbnails: roughly one every two seconds, between 8 and 120.
fn thumbnail_count(duration_seconds: f64) -> u32 {
    ((duration_seconds / 2.0).ceil() as u32).clamp(8, 120)
}

/// Serializes thumbnail generation: concurrent requests for the same recording (e.g. a
/// re-mounted editor) would otherwise share a staging folder. The second caller then
/// finds the fresh cache instead of regenerating it.
static FILMSTRIP_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn filmstrip(
    project_dir: &Path,
    recording_id: &str,
) -> Result<Vec<FilmstripFrame>, AppError> {
    let _guard = FILMSTRIP_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let cache_name = safe_cache_name(recording_id)?;
    let (file_name, source) = analysis::resolve_recording(project_dir, recording_id)?;
    let source_size_bytes = fs::metadata(&source).map(|meta| meta.len()).unwrap_or(0);
    let cache_root = project_dir.join("cache").join("filmstrip");
    let target = cache_root.join(cache_name);
    let manifest_path = target.join("manifest.json");

    if let Ok(raw) = fs::read(&manifest_path) {
        if let Ok(manifest) = serde_json::from_slice::<FilmstripManifest>(&raw) {
            let fresh = manifest.version == FILMSTRIP_VERSION
                && manifest.source_file_name == file_name
                && manifest.source_size_bytes == source_size_bytes
                && !manifest.frames.is_empty()
                && manifest
                    .frames
                    .iter()
                    .all(|frame| Path::new(&frame.path).is_file());
            if fresh {
                return Ok(manifest.frames);
            }
        }
    }

    let info = render::probe_video(&source)?;
    let count = thumbnail_count(info.duration_seconds);
    let rate = f64::from(count) / info.duration_seconds.max(0.1);

    fs::create_dir_all(&cache_root).map_err(|_| {
        AppError::new(
            "FILMSTRIP_CACHE_FAILED",
            "Screenstory could not create the thumbnail cache in this project.",
        )
    })?;
    let staging = cache_root.join(format!(".{cache_name}.tmp-{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir(&staging).map_err(|_| {
        AppError::new(
            "FILMSTRIP_CACHE_FAILED",
            "Screenstory could not create the thumbnail cache in this project.",
        )
    })?;

    let status = Command::new("ffmpeg")
        .args(["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(&source)
        .args([
            "-an",
            "-vf",
            &format!("fps={rate:.6},scale=-2:{THUMBNAIL_HEIGHT}"),
            "-frames:v",
            &count.to_string(),
            "-q:v",
            "6",
        ])
        .arg(staging.join("thumb-%04d.jpg"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| {
            AppError::new(
                "FFMPEG_MISSING",
                "FFmpeg is required to show timeline thumbnails.",
            )
        })?;
    if !status.success() {
        let _ = fs::remove_dir_all(&staging);
        return Err(AppError::new(
            "FILMSTRIP_FAILED",
            "FFmpeg could not create timeline thumbnails for this recording.",
        ));
    }

    let mut names: Vec<String> = fs::read_dir(&staging)
        .map_err(|_| {
            AppError::new(
                "FILMSTRIP_FAILED",
                "The timeline thumbnails could not be read.",
            )
        })?
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| name.starts_with("thumb-") && name.ends_with(".jpg"))
        .collect();
    names.sort();
    if names.is_empty() {
        let _ = fs::remove_dir_all(&staging);
        return Err(AppError::new(
            "FILMSTRIP_FAILED",
            "FFmpeg did not produce any timeline thumbnails.",
        ));
    }

    // Replace any previous cache atomically enough for a disposable cache.
    let _ = fs::remove_dir_all(&target);
    fs::rename(&staging, &target).map_err(|_| {
        AppError::new(
            "FILMSTRIP_CACHE_FAILED",
            "The thumbnail cache could not be saved.",
        )
    })?;

    let frames: Vec<FilmstripFrame> = names
        .iter()
        .enumerate()
        .map(|(index, name)| FilmstripFrame {
            time_ms: ((index as f64 / rate) * 1000.0).round() as u64,
            path: target.join(name).to_string_lossy().into_owned(),
        })
        .collect();
    let manifest = FilmstripManifest {
        version: FILMSTRIP_VERSION,
        source_file_name: file_name,
        source_size_bytes,
        frames: frames.clone(),
    };
    if let Ok(bytes) = serde_json::to_vec_pretty(&manifest) {
        let _ = fs::write(&manifest_path, bytes);
    }
    Ok(frames)
}

#[tauri::command]
pub async fn get_recording_media(
    recording_id: String,
    state: State<'_, AppState>,
) -> Result<RecordingMedia, AppError> {
    let project_dir = active_project(&state)?;
    blocking(move || recording_media(&project_dir, &recording_id)).await
}

#[tauri::command]
pub async fn get_filmstrip(
    recording_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<FilmstripFrame>, AppError> {
    let project_dir = active_project(&state)?;
    blocking(move || filmstrip(&project_dir, &recording_id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thumbnail_count_scales_with_duration_within_bounds() {
        assert_eq!(thumbnail_count(1.0), 8);
        assert_eq!(thumbnail_count(60.0), 30);
        assert_eq!(thumbnail_count(3600.0), 120);
    }

    #[test]
    fn cache_names_cannot_escape_the_cache_folder() {
        assert!(safe_cache_name("recording-1730000000000").is_ok());
        assert!(safe_cache_name("recording-1797156317005.mp4").is_ok());
        assert!(safe_cache_name(".hidden").is_err());
        assert!(safe_cache_name("a..b").is_err());
        assert!(safe_cache_name("../../etc").is_err());
        assert!(safe_cache_name("a/b").is_err());
        assert!(safe_cache_name("").is_err());
    }

    #[test]
    fn filmstrip_is_generated_inside_the_project_and_reused() {
        let has_ffmpeg = Command::new("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
            && Command::new("ffprobe")
                .arg("-version")
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false);
        if !has_ffmpeg {
            eprintln!("skipping: ffmpeg/ffprobe not installed");
            return;
        }
        let project = crate::storage::tests::unique_dir(&std::env::temp_dir(), "filmstrip");
        fs::create_dir_all(project.join("recordings")).unwrap();
        let video = project.join("recordings").join("rec-1.mp4");
        let made = Command::new("ffmpeg")
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x180:rate=30:duration=6",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(&video)
            .status()
            .unwrap();
        if !made.success() {
            eprintln!("skipping: libx264 unavailable");
            fs::remove_dir_all(project).unwrap();
            return;
        }
        let connection = crate::db_connection(&project).unwrap();
        connection.execute(
            "INSERT INTO recordings (id, file_name, created_at, duration_seconds) VALUES ('rec-1', 'rec-1.mp4', '1', 6)",
            [],
        ).unwrap();

        let media = recording_media(&project, "rec-1").unwrap();
        assert_eq!((media.width, media.height), (320, 180));
        assert!((5900..=6100).contains(&media.duration_ms));

        let frames = filmstrip(&project, "rec-1").unwrap();
        assert!(
            frames.len() >= 7 && frames.len() <= 8,
            "got {} frames",
            frames.len()
        );
        assert_eq!(frames[0].time_ms, 0);
        assert!(frames
            .windows(2)
            .all(|pair| pair[0].time_ms < pair[1].time_ms));
        assert!(frames.iter().all(
            |frame| Path::new(&frame.path).starts_with(project.join("cache").join("filmstrip"))
        ));
        // Second call is served from the cache without regenerating.
        let again = filmstrip(&project, "rec-1").unwrap();
        assert_eq!(frames, again);
        fs::remove_dir_all(project).unwrap();
    }
}
