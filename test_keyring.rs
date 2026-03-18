fn main() {
    let entry = keyring::Entry::new("a", "b").unwrap();
    entry.delete_password();
}
