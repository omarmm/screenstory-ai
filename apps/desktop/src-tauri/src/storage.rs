//! Project storage catalog (ADR-013).
//!
//! One JSON catalog is the single source of truth for:
//! * the folder where *new* projects are created (`storageRoot`), and
//! * the real folder of every project Screenstory knows about (`projectPaths`).
//!
//! Rules enforced here:
//! * Changing the default folder never moves, copies or forgets existing projects.
//! * Discovery is read-only: it never creates folders and skips folders it cannot read.
//! * Registered projects whose folder is missing are reported as unavailable, never dropped.
//! * Catalog read-modify-write is serialized and committed atomically.

use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

pub const PROJECT_DATABASE: &str = "project.sqlite";

/// Serializes every catalog read-modify-write in this process.
static CATALOG_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCatalog {
    pub storage_root: PathBuf,
    #[serde(default)]
    pub project_paths: BTreeMap<String, PathBuf>,
    /// Display names, used only to show projects whose folder is unavailable.
    #[serde(default)]
    pub project_names: BTreeMap<String, String>,
}

/// Where the catalog lives and which folder is the built-in default.
/// Injected so the storage rules can be tested without touching the user's real configuration.
#[derive(Debug, Clone)]
pub struct StoragePaths {
    pub config_file: PathBuf,
    pub default_root: PathBuf,
}

impl StoragePaths {
    pub fn from_env() -> Result<Self, String> {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .ok_or_else(|| "Could not locate your home folder.".to_string())?;
        let config_base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .unwrap_or_else(|| home.join(".config"));
        Ok(Self {
            config_file: config_base.join("screenstory").join("storage.json"),
            default_root: home.join("Videos").join("Screenstory").join("Projects"),
        })
    }
}

/// Identity read from a project's own database.
#[derive(Debug, Clone)]
pub struct ProjectIdentity {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct DiscoveredProject {
    pub id: String,
    pub directory: PathBuf,
    pub available: bool,
    pub cached_name: Option<String>,
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    // A poisoned lock only means another thread panicked mid-update; the catalog on disk
    // is still consistent because writes are atomic.
    CATALOG_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn has_database(directory: &Path) -> bool {
    directory.join(PROJECT_DATABASE).is_file()
}

fn read_catalog(paths: &StoragePaths) -> Result<StorageCatalog, String> {
    if paths.config_file.is_file() {
        let raw = fs::read_to_string(&paths.config_file)
            .map_err(|_| "The storage settings could not be read.".to_string())?;
        return serde_json::from_str(&raw)
            .map_err(|_| "The storage settings file is invalid.".to_string());
    }
    Ok(StorageCatalog {
        storage_root: paths.default_root.clone(),
        project_paths: BTreeMap::new(),
        project_names: BTreeMap::new(),
    })
}

fn write_catalog(paths: &StoragePaths, catalog: &StorageCatalog) -> Result<(), String> {
    let parent = paths
        .config_file
        .parent()
        .ok_or_else(|| "The configuration folder is invalid.".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|_| "The application configuration folder could not be created.".to_string())?;
    let temporary = paths.config_file.with_extension("json.tmp");
    let contents = serde_json::to_vec_pretty(catalog)
        .map_err(|_| "The storage settings could not be serialized.".to_string())?;
    fs::write(&temporary, contents)
        .map_err(|_| "The storage settings could not be saved.".to_string())?;
    fs::rename(&temporary, &paths.config_file)
        .map_err(|_| "The storage settings could not be committed.".to_string())
}

/// Load → mutate → save (only if changed), under the process-wide catalog lock.
fn update<T>(
    paths: &StoragePaths,
    change: impl FnOnce(&mut StorageCatalog) -> T,
) -> Result<T, String> {
    let _guard = lock();
    let mut catalog = read_catalog(paths)?;
    let before = catalog.clone();
    let result = change(&mut catalog);
    if catalog != before || !paths.config_file.is_file() {
        write_catalog(paths, &catalog)?;
    }
    Ok(result)
}

pub fn load_catalog(paths: &StoragePaths) -> Result<StorageCatalog, String> {
    let _guard = lock();
    read_catalog(paths)
}

pub fn register_project(
    paths: &StoragePaths,
    id: &str,
    name: &str,
    directory: &Path,
) -> Result<(), String> {
    update(paths, |catalog| {
        catalog
            .project_paths
            .insert(id.to_string(), directory.to_path_buf());
        catalog
            .project_names
            .insert(id.to_string(), name.to_string());
    })
}

pub fn unregister_project(paths: &StoragePaths, id: &str) -> Result<(), String> {
    update(paths, |catalog| {
        catalog.project_paths.remove(id);
        catalog.project_names.remove(id);
    })
}

/// Remove a project from the list *without touching any files*.
/// Only allowed while its folder is unavailable; available projects are rediscovered anyway.
pub fn forget_unavailable_project(paths: &StoragePaths, id: &str) -> Result<(), String> {
    update(paths, |catalog| {
        match catalog.project_paths.get(id) {
        None => Err("This project is not in the project list.".to_string()),
        Some(path) if has_database(path) => Err(
            "This project's folder is available. Open it, or delete it from the project list instead.".to_string(),
        ),
        Some(_) => {
            catalog.project_paths.remove(id);
            catalog.project_names.remove(id);
            Ok(())
        }
    }
    })?
}

/// Change the folder for *new* projects. Existing registrations are left untouched.
pub fn set_storage_root(paths: &StoragePaths, root: &Path) -> Result<StorageCatalog, String> {
    update(paths, |catalog| {
        catalog.storage_root = root.to_path_buf();
        catalog.clone()
    })
}

/// Folders scanned for projects. Read-only: nothing here is created.
pub fn discovery_roots(paths: &StoragePaths, catalog: &StorageCatalog) -> Vec<PathBuf> {
    let mut roots = vec![paths.default_root.clone(), catalog.storage_root.clone()];
    roots.extend(
        catalog
            .project_paths
            .values()
            .filter_map(|path| path.parent().map(Path::to_path_buf)),
    );
    roots.sort();
    roots.dedup();
    roots
}

/// The folder in which to create a new project.
/// The built-in default folder is created on first use; a custom folder must already exist,
/// so an unmounted drive is reported instead of silently writing to the filesystem underneath.
pub fn root_for_new_project(paths: &StoragePaths) -> Result<PathBuf, String> {
    let catalog = load_catalog(paths)?;
    let root = catalog.storage_root;
    if root.is_dir() {
        return Ok(root);
    }
    if root == paths.default_root {
        fs::create_dir_all(&root)
            .map_err(|_| "Could not create the Screenstory projects folder.".to_string())?;
        return Ok(root);
    }
    Err(format!(
        "The storage folder {} is not available. Connect the drive that contains it, or choose another folder in Storage settings.",
        root.display()
    ))
}

/// Find every project Screenstory knows about or can see.
/// `identify` reads the project's own metadata; folders it rejects are ignored.
pub fn discover_projects(
    paths: &StoragePaths,
    identify: impl Fn(&Path) -> Option<ProjectIdentity>,
) -> Result<Vec<DiscoveredProject>, String> {
    update(paths, |catalog| {
        let mut found: HashMap<String, DiscoveredProject> = HashMap::new();

        // 1. Registered projects first: a registered path is authoritative for its id.
        for (id, directory) in catalog.project_paths.clone() {
            if has_database(&directory) {
                if let Some(identity) = identify(&directory).filter(|identity| identity.id == id) {
                    catalog.project_names.insert(id.clone(), identity.name);
                    found.insert(
                        id.clone(),
                        DiscoveredProject {
                            id,
                            directory,
                            available: true,
                            cached_name: None,
                        },
                    );
                    continue;
                }
            }
            found.insert(
                id.clone(),
                DiscoveredProject {
                    cached_name: catalog.project_names.get(&id).cloned(),
                    id,
                    directory,
                    available: false,
                },
            );
        }

        // 2. Scan known folders for projects that are not registered yet (or whose registered
        //    folder disappeared but which exist in a known folder).
        for root in discovery_roots(paths, catalog) {
            let Ok(entries) = fs::read_dir(&root) else {
                continue;
            };
            for entry in entries.flatten() {
                let directory = entry.path();
                if !directory.is_dir() || !has_database(&directory) {
                    continue;
                }
                let Some(identity) = identify(&directory) else {
                    continue;
                };
                if found
                    .get(&identity.id)
                    .is_some_and(|existing| existing.available)
                {
                    continue;
                }
                catalog
                    .project_paths
                    .insert(identity.id.clone(), directory.clone());
                catalog
                    .project_names
                    .insert(identity.id.clone(), identity.name);
                found.insert(
                    identity.id.clone(),
                    DiscoveredProject {
                        id: identity.id,
                        directory,
                        available: true,
                        cached_name: None,
                    },
                );
            }
        }

        let mut projects: Vec<_> = found.into_values().collect();
        projects.sort_by(|a, b| a.id.cmp(&b.id));
        projects
    })
}

/// Resolve a project id to its folder. A registered folder wins; otherwise the default
/// folders are checked (projects from versions without a catalog).
pub fn resolve_project(paths: &StoragePaths, id: &str) -> Result<PathBuf, String> {
    let catalog = load_catalog(paths)?;
    if let Some(path) = catalog.project_paths.get(id) {
        if has_database(path) {
            return Ok(path.clone());
        }
    }
    for root in [paths.default_root.clone(), catalog.storage_root.clone()] {
        let candidate = root.join(id);
        if has_database(&candidate) {
            update(paths, |catalog| {
                catalog
                    .project_paths
                    .insert(id.to_string(), candidate.clone());
            })?;
            return Ok(candidate);
        }
    }
    match catalog.project_paths.get(id) {
        Some(path) => Err(format!(
            "This project's folder is not available: {}. Connect the drive that contains it and try again.",
            path.display()
        )),
        None => Err("This project could not be found.".to_string()),
    }
}

pub fn validate_storage_root(raw: &str) -> Result<PathBuf, String> {
    let requested = PathBuf::from(raw.trim());
    if !requested.is_absolute() {
        return Err("Choose an absolute folder path.".to_string());
    }
    fs::create_dir_all(&requested)
        .map_err(|_| "Screenstory cannot create or access this folder.".to_string())?;
    let canonical = requested
        .canonicalize()
        .map_err(|_| "The selected folder could not be resolved.".to_string())?;
    let probe = canonical.join(format!(".screenstory-write-check-{}", std::process::id()));
    fs::write(&probe, b"screenstory")
        .map_err(|_| "Screenstory does not have permission to write to this folder.".to_string())?;
    fs::remove_file(probe).map_err(|_| {
        "The folder passed the write check, but the temporary check file could not be removed."
            .to_string()
    })?;
    Ok(canonical)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn unique_dir(base: &Path, label: &str) -> PathBuf {
        let dir = base.join(format!(
            "screenstory-{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    pub(crate) fn test_paths(sandbox: &Path) -> StoragePaths {
        StoragePaths {
            config_file: sandbox
                .join("config")
                .join("screenstory")
                .join("storage.json"),
            default_root: sandbox
                .join("home")
                .join("Videos")
                .join("Screenstory")
                .join("Projects"),
        }
    }

    fn fake_project(root: &Path, id: &str) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(PROJECT_DATABASE), id).unwrap();
        dir
    }

    /// Identity from the fake database file contents (the id) and the folder name.
    fn identify(dir: &Path) -> Option<ProjectIdentity> {
        let id = fs::read_to_string(dir.join(PROJECT_DATABASE)).ok()?;
        Some(ProjectIdentity {
            name: format!("Project {id}"),
            id,
        })
    }

    #[test]
    fn storage_location_must_be_absolute_and_writable() {
        assert!(validate_storage_root("relative/folder").is_err());
        let root = unique_dir(&std::env::temp_dir(), "storage-test");
        let selected = validate_storage_root(root.to_str().unwrap()).unwrap();
        assert_eq!(selected, root.canonicalize().unwrap());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn older_catalogs_without_project_names_still_load() {
        let sandbox = unique_dir(&std::env::temp_dir(), "catalog-compat");
        let paths = test_paths(&sandbox);
        fs::create_dir_all(paths.config_file.parent().unwrap()).unwrap();
        fs::write(&paths.config_file, r#"{"storageRoot":"/mnt/data/Screenstory","projectPaths":{"p1-2":"/mnt/data/Screenstory/p1-2"}}"#).unwrap();
        let catalog = load_catalog(&paths).unwrap();
        assert_eq!(catalog.storage_root, PathBuf::from("/mnt/data/Screenstory"));
        assert_eq!(catalog.project_paths.len(), 1);
        assert!(catalog.project_names.is_empty());
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn changing_the_default_folder_keeps_existing_projects_in_place_and_discoverable() {
        let sandbox = unique_dir(&std::env::temp_dir(), "change-root");
        let paths = test_paths(&sandbox);
        let old = fake_project(&paths.default_root, "p100-1");
        register_project(&paths, "p100-1", "Old", &old).unwrap();

        let new_root = unique_dir(&sandbox, "new-root");
        set_storage_root(&paths, &new_root).unwrap();
        let fresh = fake_project(&new_root, "p200-1");

        let projects = discover_projects(&paths, identify).unwrap();
        let ids: Vec<_> = projects
            .iter()
            .map(|p| (p.id.as_str(), p.available))
            .collect();
        assert_eq!(ids, vec![("p100-1", true), ("p200-1", true)]);
        assert!(
            old.join(PROJECT_DATABASE).is_file(),
            "old project must not move"
        );
        assert_eq!(resolve_project(&paths, "p100-1").unwrap(), old);
        assert_eq!(resolve_project(&paths, "p200-1").unwrap(), fresh);
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn discovery_never_creates_folders_and_tolerates_missing_ones() {
        let sandbox = unique_dir(&std::env::temp_dir(), "readonly-discovery");
        let paths = test_paths(&sandbox);
        let unmounted = sandbox.join("mnt").join("data").join("Screenstory");
        set_storage_root(&paths, &unmounted).unwrap();
        register_project(
            &paths,
            "p300-1",
            "On external drive",
            &unmounted.join("p300-1"),
        )
        .unwrap();

        let projects = discover_projects(&paths, identify).unwrap();
        assert!(
            !unmounted.exists(),
            "discovery must not create the missing storage folder"
        );
        assert!(
            !paths.default_root.exists(),
            "discovery must not create the default folder"
        );
        assert_eq!(projects.len(), 1);
        assert!(!projects[0].available);
        assert_eq!(
            projects[0].cached_name.as_deref(),
            Some("On external drive")
        );
        // Still registered after discovery: unavailable projects are never dropped.
        assert!(load_catalog(&paths)
            .unwrap()
            .project_paths
            .contains_key("p300-1"));
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn new_projects_are_never_created_on_an_unavailable_custom_folder() {
        let sandbox = unique_dir(&std::env::temp_dir(), "unmounted");
        let paths = test_paths(&sandbox);
        let unmounted = sandbox.join("mnt").join("data").join("Screenstory");
        set_storage_root(&paths, &unmounted).unwrap();
        let error = root_for_new_project(&paths).unwrap_err();
        assert!(error.contains("not available"));
        assert!(!unmounted.exists());

        // The built-in default folder is created on first use.
        set_storage_root(&paths, &paths.default_root.clone()).unwrap();
        assert_eq!(root_for_new_project(&paths).unwrap(), paths.default_root);
        assert!(paths.default_root.is_dir());
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn registered_location_wins_over_a_scanned_duplicate() {
        let sandbox = unique_dir(&std::env::temp_dir(), "duplicate");
        let paths = test_paths(&sandbox);
        let custom = unique_dir(&sandbox, "custom");
        let original = fake_project(&custom, "p400-1");
        register_project(&paths, "p400-1", "Original", &original).unwrap();
        let _copy = fake_project(&paths.default_root, "p400-1");

        for _ in 0..3 {
            let projects = discover_projects(&paths, identify).unwrap();
            assert_eq!(projects.len(), 1);
            assert_eq!(projects[0].directory, original);
        }
        assert_eq!(
            load_catalog(&paths).unwrap().project_paths["p400-1"],
            original
        );
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn forgetting_is_only_possible_for_unavailable_projects_and_never_touches_files() {
        let sandbox = unique_dir(&std::env::temp_dir(), "forget");
        let paths = test_paths(&sandbox);
        let present = fake_project(&paths.default_root, "p500-1");
        register_project(&paths, "p500-1", "Present", &present).unwrap();
        register_project(
            &paths,
            "p600-1",
            "Gone",
            &sandbox.join("missing").join("p600-1"),
        )
        .unwrap();

        assert!(forget_unavailable_project(&paths, "p500-1").is_err());
        assert!(present.join(PROJECT_DATABASE).is_file());
        forget_unavailable_project(&paths, "p600-1").unwrap();
        let catalog = load_catalog(&paths).unwrap();
        assert!(catalog.project_paths.contains_key("p500-1"));
        assert!(!catalog.project_paths.contains_key("p600-1"));
        fs::remove_dir_all(sandbox).unwrap();
    }

    #[test]
    fn discovery_writes_the_catalog_only_when_something_changed() {
        let sandbox = unique_dir(&std::env::temp_dir(), "write-once");
        let paths = test_paths(&sandbox);
        fake_project(&paths.default_root, "p700-1");
        discover_projects(&paths, identify).unwrap();
        let first = fs::metadata(&paths.config_file)
            .unwrap()
            .modified()
            .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        discover_projects(&paths, identify).unwrap();
        let second = fs::metadata(&paths.config_file)
            .unwrap()
            .modified()
            .unwrap();
        assert_eq!(first, second);
        fs::remove_dir_all(sandbox).unwrap();
    }
}
