pub fn test_keyring() {
    let entry = keyring::Entry::new("a", "b").unwrap();
    let _ = entry.delete_password();
}
