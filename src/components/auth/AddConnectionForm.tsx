import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Search,
} from "lucide-react";
import {
  siGooglecloud,
  siCloudflare,
  siBackblaze,
  siDigitalocean,
  siWasabi,
  siAkamai,
  siMinio,
  siSupabase,
  siAlibabacloud,
  siHetzner,
  siVultr,
  siOvh,
  siScaleway,
  siCeph,
} from "simple-icons";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import {
  useCredentialStore,
  type CloudCredentials,
} from "../../store/credentialStore";
import { getProvider, providers, type ProviderId } from "../../lib/providers";

interface AddConnectionFormProps {
  onCancel?: () => void;
}

const providerIcons = {
  gcp: siGooglecloud,
  r2: siCloudflare,
  backblaze: siBackblaze,
  digitalocean: siDigitalocean,
  wasabi: siWasabi,
  linode: siAkamai,
  minio: siMinio,
  supabase: siSupabase,
  alibaba: siAlibabacloud,
  hetzner: siHetzner,
  vultr: siVultr,
  ovh: siOvh,
  scaleway: siScaleway,
  ceph: siCeph,
} as const;
const providerAbbreviations: Partial<Record<ProviderId, string>> = {
  aws: "AWS",
  azure: "AZ",
  oracle: "OCI",
  ibm: "IBM",
  tencent: "COS",
  storj: "ST",
};

export function ProviderIcon({ id }: { id: ProviderId }) {
  const provider = getProvider(id);
  const icon = providerIcons[id as keyof typeof providerIcons];
  const abbreviation = providerAbbreviations[id];
  return (
    <div
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
      style={{ backgroundColor: provider.color }}
    >
      {icon ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-5 w-5 fill-current"
        >
          <path d={icon.path} />
        </svg>
      ) : abbreviation ? (
        <span className="text-[10px] font-bold tracking-tight">
          {abbreviation}
        </span>
      ) : (
        <Cloud className="h-5 w-5" />
      )}
    </div>
  );
}

export function AddConnectionForm({ onCancel }: AddConnectionFormProps) {
  const { saveProfile, profiles } = useCredentialStore();
  const [selected, setSelected] = useState<ProviderId | null>(null);
  const [search, setSearch] = useState("");
  const [profileName, setProfileName] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [region, setRegion] = useState("");
  const [bucket, setBucket] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [pathStyle, setPathStyle] = useState(true);
  const [sessionToken, setSessionToken] = useState("");
  const [serviceAccount, setServiceAccount] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const provider = selected ? getProvider(selected) : null;
  const compatible =
    selected !== null &&
    selected !== "aws" &&
    selected !== "gcp" &&
    selected !== "azure";
  const suggestedEndpoint =
    provider?.endpoint?.replace(/<region>/g, region.trim() || "<region>") ?? "";
  const defaultEndpoint =
    suggestedEndpoint &&
    !suggestedEndpoint.includes("<") &&
    !suggestedEndpoint.includes("example.com")
      ? suggestedEndpoint
      : "";

  const choose = (id: ProviderId) => {
    const next = getProvider(id);
    setSelected(id);
    setProfileName("");
    setAccessKey("");
    setSecretKey("");
    setBucket("");
    setEndpoint("");
    setRegion(next.region ?? (id === "aws" ? "us-east-1" : ""));
    setPathStyle(!next.virtualHost);
    setSessionToken("");
    setServiceAccount("");
    setError("");
    setStatus("");
  };

  function credentials(): CloudCredentials {
    if (selected === "gcp") {
      const json = serviceAccount.trim();
      if (!json) throw new Error("Enter a service account JSON key.");
      try {
        JSON.parse(json);
      } catch {
        throw new Error("Invalid service account JSON.");
      }
      return { provider: "gcp", service_account_json: json };
    }
    if (!accessKey.trim() || !secretKey.trim())
      throw new Error("Enter your credentials.");
    if (selected === "azure")
      return {
        provider: "azure",
        account_name: accessKey.trim(),
        account_key: secretKey.trim(),
        bucket_name: bucket.trim() || null,
      };
    const url = endpoint.trim() || defaultEndpoint;
    if (url) {
      try {
        const parsed = new URL(url);
        if (
          !["http:", "https:"].includes(parsed.protocol) ||
          parsed.username ||
          parsed.password ||
          parsed.search ||
          parsed.hash
        )
          throw new Error();
      } catch {
        throw new Error(
          "Enter a valid storage endpoint using HTTP or HTTPS, without credentials or query parameters.",
        );
      }
    }
    const common = {
      access_key_id: accessKey.trim(),
      secret_access_key: secretKey.trim(),
      region: region.trim() || null,
      bucket_name: bucket.trim() || null,
    };
    if (selected === "aws")
      return { provider: "aws", ...common, endpoint_url: url || null };
    if (!selected || !url || !region.trim())
      throw new Error(
        "Enter the S3 API endpoint and signing region for this provider.",
      );
    return {
      provider: "s3_compatible",
      service: selected,
      ...common,
      endpoint_url: url,
      path_style: pathStyle,
      session_token: sessionToken.trim() || null,
    };
  }

  const connect = async (mode: "test" | "save") => {
    setError("");
    setStatus("");
    setBusy(mode);
    try {
      const name = profileName.trim();
      if (mode === "save") {
        if (!name) throw new Error("Enter a profile name.");
        if (name === "callback_config" || profiles.some((p) => p.name === name))
          throw new Error("Choose a unique profile name.");
      }
      const config = credentials();
      await invoke("test_storage_connection", { credentials: config });
      if (mode === "save") await saveProfile(name, config);
      else setStatus("Connection successful.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  if (!selected || !provider)
    return (
      <div className="mx-auto max-w-4xl rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-gray-900">
              Add Cloud Connection
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Choose your storage provider.
            </p>
          </div>
          {onCancel && (
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
        <div className="relative mb-5">
          <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
          <Input
            className="pl-9"
            placeholder="Search storage providers…"
            aria-label="Search storage providers"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {providers
            .filter((p) =>
              `${p.name} ${p.service} ${p.id}`
                .toLowerCase()
                .includes(search.toLowerCase().trim()),
            )
            .map((p) => (
              <button
                key={p.id}
                onClick={() => choose(p.id)}
                className="group flex items-center gap-3 rounded-lg border border-gray-200 p-3 text-left transition hover:border-blue-400 hover:bg-blue-50/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <ProviderIcon id={p.id} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-800">
                    {p.name}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {p.service}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-gray-400 group-hover:text-blue-500" />
              </button>
            ))}
        </div>
        {!providers.some((p) =>
          `${p.name} ${p.service} ${p.id}`
            .toLowerCase()
            .includes(search.toLowerCase().trim()),
        ) && (
          <p className="rounded-md bg-gray-50 p-6 text-center text-sm text-gray-500">
            No matching providers. Try a custom S3-compatible connection.
          </p>
        )}
      </div>
    );

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-gray-200 bg-white p-6 shadow-md">
      <button
        type="button"
        disabled={!!busy}
        className="mb-5 flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900"
        onClick={() => {
          setSelected(null);
          setSearch("");
        }}
      >
        <ArrowLeft className="h-4 w-4" /> All providers
      </button>
      <div className="mb-6 flex items-center gap-3">
        <ProviderIcon id={selected} />
        <div>
          <h2 className="text-xl font-semibold text-gray-900">
            {provider.name}
          </h2>
          <p className="text-sm text-gray-500">{provider.service}</p>
        </div>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void connect("save");
        }}
        onChange={() => {
          setError("");
          setStatus("");
        }}
      >
        <fieldset disabled={!!busy} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="profileName">Profile name</Label>
            <Input
              id="profileName"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="e.g. Production, Personal"
              autoFocus
              required
            />
          </div>
          {provider.hint && (
            <p className="rounded-md bg-blue-50 p-3 text-xs text-blue-800">
              {provider.hint}
            </p>
          )}
          {selected === "gcp" ? (
            <div className="space-y-2">
              <Label htmlFor="serviceAccount">Service account key (JSON)</Label>
              <Textarea
                id="serviceAccount"
                value={serviceAccount}
                onChange={(e) => setServiceAccount(e.target.value)}
                className="min-h-[160px] font-mono text-xs"
                placeholder='{"type":"service_account", ...}'
                required
              />
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="accessKey">
                  {selected === "azure"
                    ? "Storage account name"
                    : "Access key ID"}
                </Label>
                <Input
                  id="accessKey"
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="secretKey">
                  {selected === "azure"
                    ? "Storage account access key"
                    : "Secret access key"}
                </Label>
                <Input
                  id="secretKey"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  type="password"
                  autoComplete="off"
                  required
                />
              </div>
              {selected !== "azure" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="region">
                      {compatible ? "Signing region" : "Region (optional)"}
                    </Label>
                    <Input
                      id="region"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      placeholder="e.g. us-east-1"
                      required={compatible}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="endpoint">
                      {compatible
                        ? "S3 API endpoint"
                        : "Custom endpoint (optional)"}
                    </Label>
                    <Input
                      id="endpoint"
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                      placeholder={
                        suggestedEndpoint || "https://storage.example.com"
                      }
                      autoCapitalize="none"
                      spellCheck={false}
                      required={compatible && !defaultEndpoint}
                    />
                    <p className="text-xs text-gray-500">
                      {defaultEndpoint
                        ? `Defaults to ${defaultEndpoint}`
                        : "Use the exact endpoint from your storage provider."}
                    </p>
                  </div>
                  {compatible && (
                    <details className="rounded-lg border border-gray-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-gray-700">
                        Advanced settings
                      </summary>
                      <div className="mt-3 space-y-3">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={pathStyle}
                            onChange={(e) => setPathStyle(e.target.checked)}
                          />{" "}
                          Force path-style addressing
                        </label>
                        <div className="space-y-2">
                          <Label htmlFor="sessionToken">
                            Session token (optional)
                          </Label>
                          <Input
                            id="sessionToken"
                            type="password"
                            value={sessionToken}
                            onChange={(e) => setSessionToken(e.target.value)}
                          />
                        </div>
                      </div>
                    </details>
                  )}
                </>
              )}
              <div className="space-y-2">
                <Label htmlFor="bucket">
                  {selected === "azure"
                    ? "Container name (optional)"
                    : "Bucket name (optional)"}
                </Label>
                <Input
                  id="bucket"
                  value={bucket}
                  onChange={(e) => setBucket(e.target.value)}
                  autoCapitalize="none"
                  spellCheck={false}
                />
                <p className="text-xs text-gray-500">
                  Enter a name to open it directly, or leave blank to discover
                  available storage.
                </p>
              </div>
            </>
          )}
        </fieldset>
        {error && (
          <p
            role="alert"
            className="break-words rounded-md bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {status && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm text-green-700"
          >
            <CheckCircle2 className="h-4 w-4" />
            {status}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={!!busy}
            onClick={() => void connect("test")}
            className="flex-1"
          >
            {busy === "test" ? "Testing…" : "Test Connection"}
          </Button>
          <Button type="submit" disabled={!!busy} className="flex-1">
            {busy === "save" ? "Connecting…" : "Save & Connect"}
          </Button>
        </div>
      </form>
    </div>
  );
}
