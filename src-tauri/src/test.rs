pub fn check() {
    let entry = keyring::Entry::new("a", "b").unwrap();
    let _ = entry.delete_password();
}
