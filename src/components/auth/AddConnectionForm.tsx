import { useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { useCredentialStore } from "../../store/credentialStore";

interface AddConnectionFormProps {
  onCancel?: () => void;
}

export function AddConnectionForm({ onCancel }: AddConnectionFormProps) {
  const { saveProfile } = useCredentialStore();

  const [activeTab, setActiveTab] = useState("aws");

  // AWS Fields
  const [profileNameAws, setProfileNameAws] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [region, setRegion] = useState("us-east-1");
  const [bucketName, setBucketName] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");

  // GCP Fields
  const [profileNameGcp, setProfileNameGcp] = useState("");
  const [serviceAccountJson, setServiceAccountJson] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      if (activeTab === "aws") {
        if (!profileNameAws || !accessKeyId || !secretAccessKey) {
          throw new Error("Profile name, Access Key, and Secret Key are required.");
        }

        await saveProfile(profileNameAws, {
          provider: 'aws',
          access_key_id: accessKeyId,
          secret_access_key: secretAccessKey,
          region: region || null,
          bucket_name: bucketName.trim() || null,
          endpoint_url: endpointUrl || null,
        });

        setAccessKeyId("");
        setSecretAccessKey("");
      } else if (activeTab === "gcp") {
        if (!profileNameGcp || !serviceAccountJson) {
          throw new Error("Profile name and Service Account JSON are required.");
        }

        // Basic JSON validation before sending to backend
        try {
          JSON.parse(serviceAccountJson);
        } catch {
          throw new Error("Invalid JSON format in Service Account field.");
        }

        await saveProfile(profileNameGcp, {
          provider: 'gcp',
          service_account_json: serviceAccountJson,
        });

        setServiceAccountJson("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto p-6 bg-white rounded-xl shadow-md border border-gray-200">
      <h2 className="text-2xl font-bold mb-6 text-gray-800">Add Cloud Connection</h2>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full mb-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="aws">AWS (S3)</TabsTrigger>
          <TabsTrigger value="gcp">Google Cloud (GCS)</TabsTrigger>
        </TabsList>
      </Tabs>

      <form onSubmit={handleSubmit} className="space-y-4">
        {activeTab === "aws" && (
          <div className="space-y-4 animate-in fade-in-50">
            <div className="space-y-2">
              <Label htmlFor="profileNameAws">Profile Name</Label>
              <Input
                id="profileNameAws"
                value={profileNameAws}
                onChange={(e) => setProfileNameAws(e.target.value)}
                placeholder="e.g., default, production, personal"
                required={activeTab === "aws"}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="accessKeyId">Access Key ID</Label>
              <Input
                id="accessKeyId"
                value={accessKeyId}
                onChange={(e) => setAccessKeyId(e.target.value)}
                placeholder="AKIAIOSFODNN7EXAMPLE"
                required={activeTab === "aws"}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="secretAccessKey">Secret Access Key</Label>
              <Input
                id="secretAccessKey"
                type="password"
                value={secretAccessKey}
                onChange={(e) => setSecretAccessKey(e.target.value)}
                placeholder="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
                required={activeTab === "aws"}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="region">Region (Optional)</Label>
              <Input
                id="region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="e.g., us-east-1"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bucketName">Bucket name (optional)</Label>
              <Input
                id="bucketName"
                value={bucketName}
                onChange={(e) => setBucketName(e.target.value)}
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="bucketNameHelp"
              />
              <p id="bucketNameHelp" className="text-xs text-gray-500">
                Enter a bucket name to open it directly. Leave blank to discover buckets.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="endpointUrl">Custom Endpoint URL (Optional)</Label>
              <Input
                id="endpointUrl"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="e.g., https://play.min.io"
              />
              <p className="text-xs text-gray-500">Leave blank for standard AWS S3</p>
            </div>
          </div>
        )}

        {activeTab === "gcp" && (
          <div className="space-y-4 animate-in fade-in-50">
            <div className="space-y-2">
              <Label htmlFor="profileNameGcp">Profile Name</Label>
              <Input
                id="profileNameGcp"
                value={profileNameGcp}
                onChange={(e) => setProfileNameGcp(e.target.value)}
                placeholder="e.g., gcp-production, staging-storage"
                required={activeTab === "gcp"}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="serviceAccount">Service Account Key (JSON)</Label>
              <Textarea
                id="serviceAccount"
                value={serviceAccountJson}
                onChange={(e) => setServiceAccountJson(e.target.value)}
                placeholder={'{\n  "type": "service_account",\n  "project_id": "...",\n  "private_key": "...",\n  "client_email": "..."\n}'}
                required={activeTab === "gcp"}
                className="font-mono text-xs min-h-[160px]"
              />
              <p className="text-xs text-gray-500">Paste the entire contents of your Google Cloud service account JSON file.</p>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-3 pt-4">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} className="flex-1" disabled={isLoading}>
              Cancel
            </Button>
          )}
          <Button type="submit" className="flex-1" disabled={isLoading}>
            {isLoading ? "Saving..." : "Save & Connect"}
          </Button>
        </div>
      </form>
    </div>
  );
}
