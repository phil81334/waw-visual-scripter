use tauri::Manager;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            HTCAPTION, HTSYSMENU, SC_KEYMENU, SC_MOUSEMENU, WM_CONTEXTMENU, WM_NCDESTROY,
            WM_NCRBUTTONDOWN, WM_NCRBUTTONUP, WM_SYSCOMMAND,
        },
    },
};

// Let Windows handle dragging, caption buttons and Alt+F4. Intercept just the
// menu requests on the native frame; WebView2 owns the client area.
unsafe extern "system" fn window_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    match msg {
        WM_CONTEXTMENU => return 0,
        WM_NCRBUTTONDOWN | WM_NCRBUTTONUP if w == HTCAPTION as usize || w == HTSYSMENU as usize => {
            return 0
        }
        WM_SYSCOMMAND if matches!((w & 0xfff0) as u32, SC_MOUSEMENU | SC_KEYMENU) => return 0,
        WM_NCDESTROY => {
            RemoveWindowSubclass(hwnd, Some(window_proc), id);
        }
        _ => {}
    }
    DefSubclassProc(hwnd, msg, w, l)
}

pub fn disable_defaults(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let window = app
        .get_webview_window("main")
        .ok_or("Missing main window")?;
    let hwnd = window.hwnd()?.0;
    // The setup callback runs on the thread that owns the native window.
    if unsafe { SetWindowSubclass(hwnd, Some(window_proc), 1, 0) } == 0 {
        return Err("Could not configure the window's context menu".into());
    }
    window.with_webview(|view| unsafe {
        let result = view
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.Settings())
            .and_then(|settings| settings.SetAreDefaultContextMenusEnabled(false));
        if let Err(error) = result {
            eprintln!("Could not disable the WebView2 context menu: {error}");
        }
    })?;
    Ok(())
}
