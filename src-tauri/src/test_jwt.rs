use jsonwebtoken::{encode, EncodingKey, Header, Algorithm};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: String,
    company: String,
    exp: usize,
}

#[test]
fn test_jwt_encode_rs256() {
    let my_claims = Claims {
        sub: "b@b.com".to_owned(),
        company: "ACME".to_owned(),
        exp: 10000000000,
    };
    // Generate dummy RSA key for testing
    let rsa_pem = include_bytes!("../../package.json"); // Just need to test if it parses? No, need a valid RSA key.
}
