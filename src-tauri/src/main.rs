#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
#[cfg(windows)]
mod menus;

// Keep the copyable calls in the header in sync with the exported filename.
fn rename_setup_calls(source: &str, original: &str, filename: &str) -> String {
    let Some((header, body)) = source.split_once("\ninit()\n") else {
        return source.to_owned();
    };
    let mut header = header.to_owned();
    for folder in [r"maps", r"maps\mp"] {
        for entry in ["init", "main"] {
            for prefix in ["\n//     ", "\n//     result = "] {
                let call = format!("{prefix}{folder}\\{original}::{entry}(");
                let renamed = format!("{prefix}{folder}\\{filename}::{entry}(");
                header = header.replace(&call, &renamed);
            }
        }
    }
    format!("{header}\ninit()\n{body}")
}

#[cfg(test)]
mod tests {
    use super::rename_setup_calls;

    #[test]
    fn renamed_exports_keep_the_mode_folder_and_only_rewrite_setup_calls() {
        for folder in [r"maps", r"maps\mp"] {
            let header = format!("// Pre-cache\n//     {folder}\\demo::init();\n// Post-startup\n//     {folder}\\demo::main();\n");
            let body = "\ninit()\n{\n    // maps\\demo::main();\n}\n";
            assert_eq!(
                rename_setup_calls(&(header.clone() + body), "demo", "new_name"),
                header.replace("\\demo::", "\\new_name::") + body
            );
        }
    }

    #[test]
    fn renamed_graph_exports_preserve_arguments_and_the_result_assignment() {
        let header = "// Call this graph when you need it:\n//     result = maps\\mp\\append::main(items, item);\n";
        let body = "\ninit()\n{\n}\n\nmain(map_items, map_item)\n{\n    return map_items;\n}\n";
        assert_eq!(
            rename_setup_calls(&(header.to_owned() + body), "append", "append_example"),
            header.replace("\\append::", "\\append_example::") + body
        );
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(windows)]
            menus::disable_defaults(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            files::locations,
            files::list_folder,
            files::open_document,
            files::save_file,
        ])
        .run(tauri::generate_context!())
        .expect("Could not start WaW Visual Scripter");
}
