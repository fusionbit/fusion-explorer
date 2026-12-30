export type S3ProviderId =
  | "r2"
  | "backblaze"
  | "digitalocean"
  | "wasabi"
  | "linode"
  | "minio"
  | "supabase"
  | "oracle"
  | "ibm"
  | "alibaba"
  | "tencent"
  | "hetzner"
  | "vultr"
  | "ovh"
  | "scaleway"
  | "storj"
  | "ceph"
  | "custom";
export type ProviderId = "aws" | "gcp" | "azure" | S3ProviderId;

type Provider = {
  id: ProviderId;
  name: string;
  service: string;
  color: string;
  endpoint?: string;
  region?: string;
  virtualHost?: boolean;
  hint?: string;
};

export const providers: Provider[] = [
  { id: "aws", name: "Amazon Web Services", service: "S3", color: "#E57924" },
  {
    id: "gcp",
    name: "Google Cloud",
    service: "Cloud Storage",
    color: "#4285F4",
  },
  {
    id: "azure",
    name: "Microsoft Azure",
    service: "Blob Storage",
    color: "#0078D4",
  },
  {
    id: "r2",
    name: "Cloudflare",
    service: "R2",
    color: "#F48120",
    endpoint: "https://<account-id>.r2.cloudflarestorage.com",
    region: "auto",
    hint: "Use the S3 API endpoint and API token access keys from R2.",
  },
  {
    id: "backblaze",
    name: "Backblaze",
    service: "B2",
    color: "#E21D2D",
    endpoint: "https://s3.<region>.backblazeb2.com",
    hint: "Use an application key ID and application key with access to B2.",
  },
  {
    id: "digitalocean",
    name: "DigitalOcean",
    service: "Spaces",
    color: "#0080FF",
    endpoint: "https://<region>.digitaloceanspaces.com",
    region: "nyc3",
  },
  {
    id: "wasabi",
    name: "Wasabi",
    service: "Object Storage",
    color: "#299D3F",
    endpoint: "https://s3.<region>.wasabisys.com",
    region: "us-east-1",
  },
  {
    id: "linode",
    name: "Akamai / Linode",
    service: "Object Storage",
    color: "#009BD8",
    endpoint: "https://<endpoint>.linodeobjects.com",
    hint: "Copy the exact S3 endpoint and signing region from your Object Storage settings.",
  },
  {
    id: "minio",
    name: "MinIO",
    service: "Self-hosted Storage",
    color: "#C72C48",
    endpoint: "https://minio.example.com",
    region: "us-east-1",
  },
  {
    id: "supabase",
    name: "Supabase",
    service: "Storage",
    color: "#229D71",
    endpoint: "https://<project-ref>.storage.supabase.co/storage/v1/s3",
    hint: "Enable the S3 protocol and copy its endpoint, region, and access keys from Storage settings.",
  },
  {
    id: "oracle",
    name: "Oracle Cloud",
    service: "Object Storage",
    color: "#C74634",
    endpoint:
      "https://<namespace>.compat.objectstorage.<region>.oraclecloud.com",
    hint: "Use OCI Customer Secret Keys and your S3 compatibility endpoint.",
  },
  {
    id: "ibm",
    name: "IBM Cloud",
    service: "Object Storage",
    color: "#0F62FE",
    endpoint: "https://s3.<region>.cloud-object-storage.appdomain.cloud",
    hint: "Use HMAC credentials from your service credentials.",
  },
  {
    id: "alibaba",
    name: "Alibaba Cloud",
    service: "OSS",
    color: "#E76600",
    endpoint: "https://oss-<region>.aliyuncs.com",
    virtualHost: true,
    hint: "Use the S3-compatible endpoint and signing region for your OSS bucket.",
  },
  {
    id: "tencent",
    name: "Tencent Cloud",
    service: "COS",
    color: "#0052D9",
    endpoint: "https://cos.<region>.myqcloud.com",
    virtualHost: true,
    hint: "Use your COS SecretId, SecretKey and S3-compatible endpoint. Include the APPID suffix in the bucket name.",
  },
  {
    id: "hetzner",
    name: "Hetzner",
    service: "Object Storage",
    color: "#D50C2D",
    endpoint: "https://<region>.your-objectstorage.com",
    region: "fsn1",
  },
  {
    id: "vultr",
    name: "Vultr",
    service: "Object Storage",
    color: "#007BFC",
    endpoint: "https://<endpoint>.vultrobjects.com",
  },
  {
    id: "ovh",
    name: "OVHcloud",
    service: "Object Storage",
    color: "#123F8C",
    endpoint: "https://s3.<region>.io.cloud.ovh.net",
  },
  {
    id: "scaleway",
    name: "Scaleway",
    service: "Object Storage",
    color: "#6741D9",
    endpoint: "https://s3.<region>.scw.cloud",
    region: "fr-par",
  },
  {
    id: "storj",
    name: "Storj",
    service: "Object Storage",
    color: "#2683FF",
    endpoint: "https://gateway.storjshare.io",
    region: "us-east-1",
    hint: "Use the S3 gateway credentials and endpoint generated in your Storj account.",
  },
  {
    id: "ceph",
    name: "Ceph",
    service: "Object Gateway",
    color: "#D33338",
    endpoint: "https://ceph.example.com",
    region: "us-east-1",
  },
  {
    id: "custom",
    name: "Custom S3-compatible",
    service: "Object Storage",
    color: "#64748B",
    endpoint: "https://storage.example.com",
    region: "us-east-1",
  },
];

export function getProvider(id: ProviderId) {
  return (
    providers.find((provider) => provider.id === id) ??
    providers[providers.length - 1]
  );
}
