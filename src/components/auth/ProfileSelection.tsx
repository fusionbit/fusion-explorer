import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useCredentialStore, ProfileSummary } from "../../store/credentialStore";
import { Button } from "../ui/button";
import { Database, Plus, Trash2, Cloud } from "lucide-react";
import { AddConnectionForm } from "./AddConnectionForm";
import { FusionLoading, FusionLogo } from "../ui/fusion-logo";

export function ProfileSelection() {
  const { profiles, setActiveProfile, deleteProfile } = useCredentialStore();
  const [showAddForm, setShowAddForm] = useState(false);
  const [isLoading, setIsLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [cacheStatus, setCacheStatus] = useState("");

  const clearThumbnails = async () => {
    setCacheStatus("Clearing…");
    try {
      await invoke("clear_thumbnails");
      setCacheStatus("Thumbnail cache cleared.");
    } catch {
      setCacheStatus("Could not clear the thumbnail cache.");
    }
  };

  const handleSelect = async (profileName: string) => {
    if (isLoading) return;
    setError(null);
    setIsLoading(profileName);
    try {
      await setActiveProfile(profileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent, profileName: string) => {
    e.stopPropagation();
    if (isLoading) return;
    if (confirm(`Are you sure you want to delete the connection profile "${profileName}"?`)) {
      await deleteProfile(profileName);
    }
  };

  if (showAddForm) {
    return (
      <div className="flex-1 flex flex-col h-screen bg-[#F4F6F8] overflow-y-auto">
        <div className="p-4 sm:p-8">
          <AddConnectionForm onCancel={() => setShowAddForm(false)} />
        </div>
      </div>
    );
  }

  if (profiles.length === 0) {
    return (
      <div className="flex-1 flex flex-col h-screen bg-[#F4F6F8] items-center justify-center p-4">
        <div className="text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mb-5 shadow-sm ring-1 ring-blue-100">
            <FusionLogo className="w-9" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#1A1F36] mb-2">Set up Cloud Connection</h2>
          <p className="text-[14px] text-[#6B7280] mb-8 max-w-sm">
            Add your AWS or Google Cloud credentials to access buckets, manage files, and explore objects.
          </p>
          <Button
            onClick={() => setShowAddForm(true)}
            variant="outline"
            className="bg-white hover:bg-gray-50 text-gray-700 border-gray-200 shadow-sm rounded-lg"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Connection
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-screen bg-[#F4F6F8] overflow-y-auto">
      <div className="max-w-7xl w-full mx-auto p-8 pt-12">
        <div className="flex items-center justify-between mb-8">
          <h1 className="flex items-center gap-3 text-[20px] font-semibold text-[#1A1F36]">
            <FusionLogo className="w-8" />
            Profiles
          </h1>
          <Button
            onClick={() => setShowAddForm(true)}
            disabled={!!isLoading}
            variant="outline"
            className="bg-white hover:bg-gray-50 text-gray-700 border-gray-200 shadow-sm h-9 px-4 rounded-lg"
          >
            <Plus className="w-4 h-4 mr-2" />
            New Connection
          </Button>
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 break-words">{error}</p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {profiles.map((profile: ProfileSummary) => {
            const isAws = profile.provider === 'aws';
            return (
              <div
                key={profile.name}
                onClick={() => handleSelect(profile.name)}
                className={`
                  group relative bg-white border border-transparent rounded-2xl p-4 cursor-pointer 
                  transition-all shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:shadow-md hover:border-gray-200 flex items-center gap-4
                  ${isLoading === profile.name ? 'opacity-75 pointer-events-none' : ''}
                `}
              >
                <div className={`w-[46px] h-[46px] rounded-[14px] flex items-center justify-center shrink-0 shadow-sm ${isAws ? 'bg-[#E85D22]' : 'bg-[#4285F4]'
                  }`}>
                  {isAws ? (
                    <Database className="w-[22px] h-[22px] text-white" />
                  ) : (
                    <Cloud className="w-[22px] h-[22px] text-white" />
                  )}
                </div>

                <div className="flex-1 min-w-0 py-0.5">
                  <h3 className="font-semibold text-[#1A1F36] text-[15px] truncate pr-8" title={profile.name}>
                    {profile.name}
                  </h3>
                  <p className="text-[13px] text-[#6B7280] mt-0.5 truncate">
                    {isAws ? 'aws, s3, explorer' : 'gcp, gcs, explorer'}
                  </p>
                </div>

                {isLoading === profile.name ? (
                  <div className="absolute right-4 top-1/2 -translate-y-1/2">
                    <FusionLoading compact label={`Opening ${profile.name}…`} />
                  </div>
                ) : (
                  <button
                    onClick={(e) => handleDelete(e, profile.name)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Delete connection"
                  >
                    <Trash2 className="w-[18px] h-[18px]" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-6 flex items-center gap-3 text-xs text-gray-500">
          <button type="button" disabled={!!isLoading || cacheStatus === "Clearing…"}
            className="flex items-center gap-1.5 hover:text-gray-800 disabled:opacity-50"
            title="Remove saved thumbnails for all profiles on this device"
            onClick={clearThumbnails}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear thumbnail cache
          </button>
          <span role="status">{cacheStatus}</span>
        </div>
      </div>
    </div>
  );
}
