use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCatalog {
    pub storage_root: PathBuf,
    #[serde(default)]
    pub project_paths: HashMap<String, PathBuf>,
}

fn config_file() -> Result<PathBuf, String> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or_else(|| "Could not locate the application configuration folder.".to_string())?;
    Ok(base.join("screenstory").join("storage.json"))
}

pub fn legacy_projects_root() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| "Could not locate your home folder.".to_string())?;
    Ok(home.join("Videos").join("Screenstory").join("Projects"))
}

pub fn load_catalog() -> Result<StorageCatalog, String> {
    let path = config_file()?;
    if path.is_file() {
        let raw = fs::read_to_string(&path)
            .map_err(|_| "The storage settings could not be read.".to_string())?;
        return serde_json::from_str(&raw)
            .map_err(|_| "The storage settings file is invalid.".to_string());
    }
    Ok(StorageCatalog {
        storage_root: legacy_projects_root()?,
        project_paths: HashMap::new(),
    })
}

pub fn save_catalog(catalog: &StorageCatalog) -> Result<(), String> {
    let path = config_file()?;
    let parent = path.parent().ok_or_else(|| "The configuration folder is invalid.".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|_| "The application configuration folder could not be created.".to_string())?;
    let temporary = path.with_extension("json.tmp");
    let contents = serde_json::to_vec_pretty(catalog)
        .map_err(|_| "The storage settings could not be serialized.".to_string())?;
    fs::write(&temporary, contents)
        .map_err(|_| "The storage settings could not be saved.".to_string())?;
    fs::rename(&temporary, &path)
        .map_err(|_| "The storage settings could not be committed.".to_string())
}

pub fn unregister_project(id: &str) -> Result<(), String> {\n    let mut catalog = load_catalog()?;\n    catalog.project_paths.remove(id);\n    save_catalog(&catalog)\n}\n\npub fn register_project(id: &str, directory: &Path) -> Result<(), String> {
    let mut catalog = load_catalog()?;
    catalog.project_paths.insert(id.to_string(), directory.to_path_buf());
    save_catalog(&catalog)
}

pub fn resolve_project(id: &str) -> Result<PathBuf, String> {
    let catalog = load_catalog()?;
    if let Some(path) = catalog.project_paths.get(id) {
        if path.join("project.sqlite").is_file() {
            return Ok(path.clone());
        }
    }
    for root in [legacy_projects_root()?, catalog.storage_root.clone()] {
        let candidate = root.join(id);
        if candidate.join("project.sqlite").is_file() {
            let _ = register_project(id, &candidate);
            return Ok(candidate);
        }
    }
    Err("This project could not be found in its saved location.".to_string())
}

pub fn project_roots() -> Result<Vec<PathBuf>, String> {
    let catalog = load_catalog()?;
    let mut roots = vec![legacy_projects_root()?, catalog.storage_root];
    roots.extend(catalog.project_paths.values().filter_map(|path| path.parent().map(Path::to_path_buf)));
    roots.sort();
    roots.dedup();
    Ok(roots)
}

pub fn validate_storage_root(raw: &str) -> Result<PathBuf, String> {
    let requested = PathBuf::from(raw.trim());
    if !requested.is_absolute() {
        return Err("Choose an absolute folder path.".to_string());
    }
    fs::create_dir_all(&requested)
        .map_err(|_| "Screenstory cannot create or access this folder.".to_string())?;
    let canonical = requested.canonicalize()
        .map_err(|_| "The selected folder could not be resolved.".to_string())?;
    let probe = canonical.join(format!(".screenstory-write-check-{}", std::process::id()));
    fs::write(&probe, b"screenstory")
        .map_err(|_| "Screenstory does not have permission to write to this folder.".to_string())?;
    fs::remove_file(probe)
        .map_err(|_| "The folder passed the write check, but the temporary check file could not be removed.".to_string())?;
    Ok(canonical)
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn storage_location_must_be_absolute_and_writable() {
        assert!(validate_storage_root("relative/folder").is_err());
        let root = std::env::temp_dir().join(format!(
            "screenstory-storage-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        let selected = validate_storage_root(root.to_str().unwrap()).unwrap();
        assert_eq!(selected, root.canonicalize().unwrap());
        fs::remove_dir_all(root).unwrap();
    }
}
