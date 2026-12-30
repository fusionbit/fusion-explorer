import { setThumbnailSession } from "../lib/thumbnail";
import type { ProviderId, S3ProviderId } from "../lib/providers";
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { useExplorerStore } from './explorerStore';
import { useTransferStore } from './transferStore';

export interface AwsCredentials {
  provider: 'aws';
  access_key_id: string;
  secret_access_key: string;
  region?: string | null;
  bucket_name?: string | null;
  endpoint_url?: string | null;
}

export interface GcpCredentials {
  provider: 'gcp';
  service_account_json: string;
}

export interface S3CompatibleCredentials extends Omit<AwsCredentials, 'provider'> {
  provider: 's3_compatible';
  service: S3ProviderId;
  endpoint_url: string;
  path_style: boolean;
  session_token?: string | null;
}

export interface AzureCredentials {
  provider: 'azure';
  account_name: string;
  account_key: string;
  bucket_name?: string | null;
}

export type CloudCredentials = AwsCredentials | GcpCredentials | S3CompatibleCredentials | AzureCredentials;

export function getProfileProvider(credentials: CloudCredentials): ProviderId {
  return credentials.provider === 's3_compatible' ? credentials.service : credentials.provider;
}

export interface ProfileSummary {
  name: string;
  provider: ProviderId;
}

interface CredentialState {
  activeProfile: string | null;
  credentials: CloudCredentials | null;
  isAuthenticated: boolean;
  profiles: ProfileSummary[];

  setActiveProfile: (profile: string) => Promise<void>;
  saveProfile: (profile: string, credentials: CloudCredentials) => Promise<void>;
  deleteProfile: (profile: string) => Promise<void>;
  logout: () => void;
  loadProfiles: () => Promise<void>;
}

const getStoredProfiles = (): ProfileSummary[] => {
  const stored = localStorage.getItem('cloud_profiles');
  if (!stored) {
    const oldStored = localStorage.getItem('aws_profiles');
    if (oldStored) {
      const parsed: string[] = JSON.parse(oldStored);
      const mapped: ProfileSummary[] = parsed.map(name => ({ name, provider: 'aws' }));
      localStorage.setItem('cloud_profiles', JSON.stringify(mapped));
      return mapped;
    }
    return [];
  }

  const parsed = JSON.parse(stored);
  return parsed.map((item: any) => {
    if (typeof item === 'string') {
      return { name: item, provider: 'aws' };
    }
    return item;
  });
};

const saveStoredProfiles = (profiles: ProfileSummary[]) => {
  localStorage.setItem('cloud_profiles', JSON.stringify(profiles));
};

export const useCredentialStore = create<CredentialState>((set, get) => ({
  activeProfile: null,
  credentials: null,
  isAuthenticated: false,
  profiles: getStoredProfiles(),

  loadProfiles: async () => {
    set({ profiles: getStoredProfiles() });
  },

  setActiveProfile: async (profile: string) => {
    try {
      const session = crypto.getRandomValues(new Uint32Array(4)).join("-");
      const credentials = await invoke<CloudCredentials>('init_s3_client', { profile, session });
      const explorer = useExplorerStore.getState();
      explorer.resetSession();
      setThumbnailSession(session);
      if ('bucket_name' in credentials && credentials.bucket_name) {
        explorer.setSelectedBucket(credentials.bucket_name);
      }
      set({
        activeProfile: profile,
        credentials,
        isAuthenticated: true
      });
    } catch (error) {
      console.error('Failed to load profile credentials:', error);
      set({
        activeProfile: null,
        credentials: null,
        isAuthenticated: false
      });
      throw error;
    }
  },

  saveProfile: async (profile: string, credentials: CloudCredentials) => {
    try {
      await invoke('save_credentials', { profile, credentials });
      const currentProfiles = get().profiles;
      const summary = { name: profile, provider: getProfileProvider(credentials) };
      const newProfiles = currentProfiles.some(p => p.name === profile)
        ? currentProfiles.map(p => p.name === profile ? summary : p)
        : [...currentProfiles, summary];
      saveStoredProfiles(newProfiles);
      set({ profiles: newProfiles });

      await get().setActiveProfile(profile);
    } catch (error) {
      console.error('Failed to save or open profile:', error);
      throw error;
    }
  },

  deleteProfile: async (profile: string) => {
    try {
      await invoke('delete_credentials', { profile });
      if (get().activeProfile === profile) useExplorerStore.getState().resetSession();
      const newProfiles = get().profiles.filter(p => p.name !== profile);
      saveStoredProfiles(newProfiles);

      set((state) => ({
        profiles: newProfiles,
        ...(state.activeProfile === profile ? {
          activeProfile: null,
          credentials: null,
          isAuthenticated: false
        } : {})
      }));
    } catch (error) {
      console.error('Failed to delete profile:', error);
      throw error;
    }
  },

  logout: () => {
    useExplorerStore.getState().resetSession();
    useTransferStore.setState({ transfers: {}, isQueueOpen: false });
    set({
      activeProfile: null,
      credentials: null,
      isAuthenticated: false
    });
  }
}));
