use aws_config::{meta::region::RegionProviderChain, Region};
use aws_credential_types::Credentials;
use aws_sdk_s3::Client;
use std::sync::{Arc, Mutex};
use tauri::State;

use super::auth::{load_credentials, CloudCredentials};
use crate::storage::{aws::AwsStorage, azure::AzureStorage, gcp::GcpStorage, StorageClient};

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
    compatible: bool,
    path_style: bool,
    session_token: Option<String>,
) -> Result<Client, String> {
    let region_provider = RegionProviderChain::first_try(region.clone().map(Region::new))
        .or_default_provider()
        .or_else(Region::new("us-east-1"));

    let aws_credentials = Credentials::new(
        access_key_id,
        secret_access_key,
        session_token,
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
            s3_config_builder = s3_config_builder.force_path_style(path_style);
        }
    }

    if compatible {
        // Some S3-compatible servers do not implement the SDK's optional checksum headers.
        s3_config_builder = s3_config_builder
            .request_checksum_calculation(
                aws_sdk_s3::config::RequestChecksumCalculation::WhenRequired,
            )
            .response_checksum_validation(
                aws_sdk_s3::config::ResponseChecksumValidation::WhenRequired,
            );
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
    *thumbnails.0.lock().map_err(|e| e.to_string())? = Some(super::thumbnails::Session::new(
        session,
        &profile,
        &credentials,
    ));
    *state_client = Some(client);

    Ok(credentials)
}

pub async fn client_for_credentials(
    credentials: &CloudCredentials,
) -> Result<Arc<dyn StorageClient>, String> {
    let client: Arc<dyn StorageClient> = match credentials {
        CloudCredentials::Aws {
            access_key_id,
            secret_access_key,
            region,
            bucket_name,
            endpoint_url,
        } => {
            let custom = endpoint_url.as_ref().is_some_and(|value| !value.is_empty());
            let s3_client = create_aws_client(
                access_key_id,
                secret_access_key,
                region,
                endpoint_url,
                custom,
                true,
                None,
            )
            .await?;
            if custom {
                Arc::new(AwsStorage::new_compatible(
                    s3_client,
                    bucket_name.clone(),
                    "custom",
                ))
            } else {
                Arc::new(AwsStorage::new(s3_client, bucket_name.clone()))
            }
        }
        CloudCredentials::S3Compatible {
            service,
            access_key_id,
            secret_access_key,
            region,
            bucket_name,
            endpoint_url,
            path_style,
            session_token,
        } => {
            let endpoint =
                reqwest::Url::parse(endpoint_url).map_err(|_| "Invalid S3 endpoint URL.")?;
            if !matches!(endpoint.scheme(), "http" | "https")
                || endpoint.host_str().is_none()
                || !endpoint.username().is_empty()
                || endpoint.password().is_some()
                || endpoint.query().is_some()
                || endpoint.fragment().is_some()
            {
                return Err("Invalid S3 endpoint URL. Use HTTP or HTTPS without embedded credentials or query parameters.".into());
            }
            if region.as_ref().is_none_or(|value| value.trim().is_empty()) {
                return Err("A signing region is required for S3-compatible storage.".into());
            }
            let s3_client = create_aws_client(
                access_key_id,
                secret_access_key,
                region,
                &Some(endpoint_url.clone()),
                true,
                *path_style,
                session_token.clone(),
            )
            .await?;
            Arc::new(AwsStorage::new_compatible(
                s3_client,
                bucket_name.clone(),
                service,
            ))
        }
        CloudCredentials::Azure {
            account_name,
            account_key,
            bucket_name,
        } => Arc::new(AzureStorage::new(
            account_name,
            account_key,
            bucket_name.clone(),
        )?),
        CloudCredentials::Gcp {
            service_account_json,
        } => {
            let gcp_client = GcpStorage::new(service_account_json).await?;
            Arc::new(gcp_client)
        }
    };
    Ok(client)
}

#[tauri::command]
pub async fn test_storage_connection(credentials: CloudCredentials) -> Result<(), String> {
    tokio::time::timeout(std::time::Duration::from_secs(30), async {
        let client = client_for_credentials(&credentials).await?;
        client.test_connection().await
    })
    .await
    .map_err(|_| "Connection timed out. Check the endpoint and network.".to_string())?
}
