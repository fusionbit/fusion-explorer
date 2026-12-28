use aws_config::{meta::region::RegionProviderChain, Region};
use aws_credential_types::Credentials;
use aws_sdk_s3::Client;
use std::sync::{Arc, Mutex};
use tauri::State;

use super::auth::{load_credentials, CloudCredentials};
use crate::storage::{StorageClient, aws::AwsStorage, gcp::GcpStorage};

pub struct S3ClientState {
    pub client: Mutex<Option<Arc<dyn StorageClient>>>,
}

impl S3ClientState {
    pub fn new() -> Self {
        Self {
            client: Mutex::new(None),
        }
    }
}

pub async fn create_aws_client(
    access_key_id: &str,
    secret_access_key: &str,
    region: &Option<String>,
    endpoint_url: &Option<String>,
) -> Result<Client, String> {
    let region_provider = RegionProviderChain::first_try(region.clone().map(Region::new))
        .or_default_provider()
        .or_else(Region::new("us-east-1"));

    let aws_credentials = Credentials::new(
        access_key_id.clone(),
        secret_access_key.clone(),
        None,
        None,
        "aws-s3-explorer",
    );

    let mut config_builder = aws_config::defaults(aws_config::BehaviorVersion::latest())
        .region(region_provider)
        .credentials_provider(aws_credentials);

    if let Some(endpoint) = endpoint_url {
        if !endpoint.is_empty() {
            config_builder = config_builder.endpoint_url(endpoint);
        }
    }

    let config = config_builder.load().await;

    let mut s3_config_builder = aws_sdk_s3::config::Builder::from(&config);
    if let Some(endpoint) = endpoint_url {
        if !endpoint.is_empty() {
            s3_config_builder = s3_config_builder.force_path_style(true);
        }
    }

    Ok(Client::from_conf(s3_config_builder.build()))
}

#[tauri::command]
pub async fn init_s3_client(
    profile: String,
    session: String,
    thumbnails: State<'_, super::thumbnails::Thumbnails>,
    state: State<'_, S3ClientState>,
) -> Result<CloudCredentials, String> {
    let credentials = load_credentials(profile.clone()).await?;

    let client = client_for_credentials(&credentials).await?;

    let mut state_client = state.client.lock().map_err(|e| e.to_string())?;
    *thumbnails.0.lock().map_err(|e| e.to_string())? =
        Some(super::thumbnails::Session::new(session, &profile, &credentials));
    *state_client = Some(client);

    Ok(credentials)
}

pub async fn client_for_credentials(credentials: &CloudCredentials) -> Result<Arc<dyn StorageClient>, String> {
    let client: Arc<dyn StorageClient> = match credentials {
        CloudCredentials::Aws {
            access_key_id,
            secret_access_key,
            region,
            bucket_name,
            endpoint_url,
        } => {
            let s3_client = create_aws_client(access_key_id, secret_access_key, region, endpoint_url).await?;
            Arc::new(AwsStorage::new(s3_client, bucket_name.clone()))
        },
        CloudCredentials::Gcp { service_account_json } => {
            let gcp_client = GcpStorage::new(service_account_json).await?;
            Arc::new(gcp_client)
        }
    };
    Ok(client)
}
