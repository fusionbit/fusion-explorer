mod commands;
mod storage;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::thumbnails::Thumbnails::default())
        .manage(commands::client::S3ClientState::new())
        .manage(commands::transfer::DownloadCancelFlag::new())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::thumbnails::read_thumbnail,
            commands::thumbnails::save_thumbnail,
            commands::thumbnails::clear_thumbnails,
            commands::thumbnails::end_thumbnail_session,
            commands::auth::save_credentials,
            commands::auth::load_credentials,
            commands::auth::delete_credentials,
            commands::client::init_s3_client,
            commands::client::test_storage_connection,
            commands::buckets::list_buckets,
            commands::objects::list_objects,
            commands::objects::preview_bytes,
            commands::objects::move_files,
            commands::upload_paths::prepare_uploads,
            commands::local_drives::list_local_drives,
            commands::local_drives::list_local_folder,
            commands::local_drives::list_profile_buckets,
            commands::local_drives::transfer_local_paths,
            commands::transfer::upload_file,
            commands::transfer::download_file,
            commands::transfer::create_folder,
            commands::transfer::delete_objects,
            commands::transfer::cancel_download,
            commands::transfer::download_files_as_zip,
            commands::rename::rename_object,
            commands::presigned::generate_presigned_url,
            commands::callback::save_callback_config,
            commands::callback::load_callback_config,
            commands::callback::delete_callback_config
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
