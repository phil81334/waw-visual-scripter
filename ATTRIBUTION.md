# Credits and attribution

WaW Visual Scripter was created by [phil81334](https://github.com/phil81334). The application code, behaviour starters and original reference descriptions are distributed under [GPL-3.0-only](LICENCE).

## World at War scripting

The engine command list was checked against the World at War Modtools wordfile. Each documented call form cites a stock GSC call site. The utility reference also identifies the script that defines each helper. The UGX All-in-One template informed the Zombies map integration instructions. The editor includes the reference data, examples and generator. It reads no installed game assets during normal use.

Treyarch and Activision are credited for World at War and its original Modtools. The UGX script reference and Zeroy’s scripting wiki provided background on GSC. [UGX script reference](https://www.ugx-mods.com/script/) · [Zeroy’s WaW scripting basics](https://wiki.zeroy.com/index.php?title=Call_of_Duty_5:_Scripting_Basics)

## Desktop dependencies

| Project | Use | Upstream licence |
| --- | --- | --- |
| [Tauri and tauri-build](https://github.com/tauri-apps/tauri) | Windows application host and build tooling | MIT or Apache-2.0 |
| [Serde](https://github.com/serde-rs/serde) | Serialising the file picker's folder listings | MIT or Apache-2.0 |
| [tempfile](https://github.com/Stebalien/tempfile) | Writing a temporary file before replacing the destination | MIT or Apache-2.0 |
| [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) | Installed Windows web runtime | Microsoft terms |

The release includes a package index, source links and the upstream licence texts for the Windows dependency tree. The WebView2 bindings retain Bill Avery’s MIT notice. [Third-party notices](THIRD-PARTY-NOTICES.txt) · [WebView2 bindings licence](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE)

Exact Rust package versions are recorded in [Cargo.lock](src-tauri/Cargo.lock). Playwright is used for development verification. [Playwright licence](https://github.com/microsoft/playwright/blob/main/LICENSE)
