use serde::Serialize;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::path::{Component, Path, PathBuf, Prefix};
use tauri::Manager;

const DOCUMENT_LIMIT: usize = 1_000_000;

#[derive(Serialize)]
pub struct Locations {
    home: PathBuf,
    drives: Vec<String>,
}

#[tauri::command]
pub fn locations(app: tauri::AppHandle) -> Result<Locations, String> {
    let paths = app.path();
    let home = paths
        .document_dir()
        .ok()
        .filter(|p| p.is_dir())
        .or_else(|| paths.home_dir().ok())
        .ok_or("Could not locate your folders.")?;
    #[cfg(windows)]
    let drives = {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetLogicalDrives() -> u32;
        }
        // This returns a bitmask without opening removable or network drives.
        let mask = unsafe { GetLogicalDrives() };
        (0..26)
            .filter(|i| mask & (1 << i) != 0)
            .map(|i| format!("{}:\\", (b'A' + i) as char))
            .collect()
    };
    #[cfg(not(windows))]
    let drives = Vec::new();
    Ok(Locations { home, drives })
}

fn valid_name(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&base.as_str())
        || ["COM", "LPT"].iter().any(|prefix| {
            base.strip_prefix(prefix).is_some_and(|suffix| {
                suffix.chars().count() == 1 && "123456789¹²³".contains(suffix)
            })
        });
    !name.is_empty()
        && !device
        && !name.ends_with(['.', ' '])
        && !name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
}

fn directory(raw: &str) -> Result<&Path, String> {
    let path = Path::new(raw);
    if !path.is_absolute()
        || !path.components().all(|part| match part {
            Component::Prefix(p) => matches!(p.kind(), Prefix::Disk(_) | Prefix::UNC(_, _)),
            Component::RootDir => true,
            Component::Normal(name) => name.to_str().is_some_and(valid_name),
            _ => false,
        })
    {
        return Err("Enter a full folder path, such as C:\\Maps.".into());
    }
    Ok(path)
}

fn destination(folder: &str, name: &str, script: bool) -> Result<PathBuf, String> {
    let ext = if script { "gsc" } else { "wawvs" };
    if !valid_name(name)
        || !Path::new(name)
            .extension()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.eq_ignore_ascii_case(ext))
    {
        return Err(format!("Enter a filename ending in .{ext}."));
    }
    if script {
        let stem = Path::new(name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        if !stem.starts_with(|c: char| c.is_ascii_alphabetic())
            || !stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            return Err(
                "Start the script name with a letter and use only letters, numbers or underscores."
                    .into(),
            );
        }
    }
    Ok(directory(folder)?.join(name))
}

#[derive(Serialize)]
pub struct Listing {
    parent: Option<PathBuf>,
    folders: Vec<String>,
    files: Vec<String>,
}

#[tauri::command]
pub async fn list_folder(folder: String, script: bool) -> Result<Listing, String> {
    let path = directory(&folder)?;
    let mut listing = Listing {
        parent: path.parent().map(Path::to_owned),
        folders: vec![],
        files: vec![],
    };
    let ext = if script { "gsc" } else { "wawvs" };
    for entry in fs::read_dir(path).map_err(|e| format!("Could not open this folder. {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() || (kind.is_symlink() && entry.path().is_dir()) {
            listing.folders.push(name);
        } else if entry
            .path()
            .extension()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.eq_ignore_ascii_case(ext))
        {
            listing.files.push(name);
        }
    }
    listing
        .folders
        .sort_by_cached_key(|name| name.to_lowercase());
    listing.files.sort_by_cached_key(|name| name.to_lowercase());
    Ok(listing)
}

#[tauri::command]
pub async fn open_document(folder: String, name: String) -> Result<String, String> {
    let path = destination(&folder, &name, false)?;
    let file = File::open(path).map_err(|e| format!("Could not open {name}. {e}"))?;
    let mut bytes = Vec::new();
    file.take(DOCUMENT_LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > DOCUMENT_LIMIT {
        return Err("This document exceeds 1 MB.".into());
    }
    String::from_utf8(bytes).map_err(|_| "This behaviour document is not UTF-8 text.".into())
}

#[tauri::command]
pub async fn save_file(
    folder: String,
    name: String,
    stem: String,
    script: bool,
    contents: String,
    overwrite: bool,
) -> Result<bool, String> {
    let path = destination(&folder, &name, script)?;
    if !script && contents.len() > DOCUMENT_LIMIT {
        return Err("This document exceeds 1 MB.".into());
    }
    let filename = path.file_stem().and_then(|v| v.to_str()).unwrap_or("");
    let contents = if script && filename != stem {
        super::rename_setup_calls(&contents, &stem, filename)
    } else {
        contents
    };
    let mut temporary = tempfile::NamedTempFile::new_in(&folder).map_err(|e| e.to_string())?;
    temporary
        .write_all(contents.as_bytes())
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|e| format!("Could not write {name}. {e}"))?;
    // Exclusive creation also catches a file that appeared after the folder was listed.
    let result = if overwrite {
        temporary.persist(path)
    } else {
        temporary.persist_noclobber(path)
    };
    match result {
        Ok(_) => Ok(true),
        Err(e) if !overwrite && e.error.kind() == ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(format!("Could not save {name}. {}", e.error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_save_requires_explicit_replacement_and_remains_readable() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().to_str().unwrap().to_owned();
        let name = "Test behaviour.wawvs".to_owned();
        tauri::async_runtime::block_on(async {
            let save = |text: String, overwrite| {
                save_file(
                    folder.clone(),
                    name.clone(),
                    "test".into(),
                    false,
                    text,
                    overwrite,
                )
            };
            assert!(save("first".into(), false).await.unwrap());
            assert!(!save("second".into(), false).await.unwrap());
            assert_eq!(
                open_document(folder.clone(), name.clone()).await.unwrap(),
                "first"
            );
            assert!(save("second".into(), true).await.unwrap());
            assert!(save("a".repeat(DOCUMENT_LIMIT + 1), true).await.is_err());
            assert_eq!(
                open_document(folder.clone(), name.clone()).await.unwrap(),
                "second"
            );
        });
    }

    #[test]
    fn filenames_stay_in_the_selected_folder_and_use_the_requested_type() {
        let folder = std::env::temp_dir();
        let folder = folder.to_str().unwrap();
        for name in [
            r"..\outside.wawvs",
            "NUL.wawvs",
            "demo.gsc",
            "demo:alt.wawvs",
        ] {
            assert!(destination(folder, name, false).is_err());
        }
        assert!(destination(folder, "two words.gsc", true).is_err());
        assert!(destination(folder, "my_script.GSC", true).is_ok());
    }
}
