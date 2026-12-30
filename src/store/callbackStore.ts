import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';

export type S3ObjectProperty = 
  | 'key'
  | 'bucket'
  | 'file_name'
  | 'file_extension'
  | 'parent_folder'
  | 's3_uri'
  | 'arn'
  | 'object_url'
  | 'size'
  | 'etag'
  | 'content_type';

export interface ParameterMapping {
  parameter_name: string;
  source: S3ObjectProperty;
  custom_value?: string;
}

export interface CallbackConfig {
  enabled: boolean;
  url: string;
  method: HttpMethod;
  headers: Record<string, string>;
  parameter_mappings: ParameterMapping[];
  timeout_seconds: number;
  retry_count: number;
}

interface CallbackState {
  config: CallbackConfig;
  isLoading: boolean;
  error: string | null;
  
  loadConfig: () => Promise<void>;
  saveConfig: (config: CallbackConfig) => Promise<void>;
  deleteConfig: () => Promise<void>;
  setConfig: (config: CallbackConfig) => void;
}

const defaultConfig: CallbackConfig = {
  enabled: false,
  url: '',
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  parameter_mappings: [
    { parameter_name: 's3_key', source: 'key' },
    { parameter_name: 'bucket', source: 'bucket' },
    { parameter_name: 'file_name', source: 'file_name' },
    { parameter_name: 'status', source: 'key', custom_value: 'uploaded' },
  ],
  timeout_seconds: 30,
  retry_count: 3,
};

export const useCallbackStore = create<CallbackState>((set) => ({
  config: defaultConfig,
  isLoading: false,
  error: null,

  loadConfig: async () => {
    set({ isLoading: true, error: null });
    try {
      const config = await invoke<CallbackConfig>('load_callback_config');
      set({ config, isLoading: false });
    } catch (err) {
      set({ config: defaultConfig, isLoading: false });
    }
  },

  saveConfig: async (config: CallbackConfig) => {
    set({ isLoading: true, error: null });
    try {
      await invoke('save_callback_config', { config });
      set({ config, isLoading: false });
    } catch (err) {
      set({ 
        error: err instanceof Error ? err.message : String(err), 
        isLoading: false 
      });
      throw err;
    }
  },

  deleteConfig: async () => {
    set({ isLoading: true, error: null });
    try {
      await invoke('delete_callback_config');
      set({ config: defaultConfig, isLoading: false });
    } catch (err) {
      set({ 
        error: err instanceof Error ? err.message : String(err), 
        isLoading: false 
      });
      throw err;
    }
  },

  setConfig: (config: CallbackConfig) => {
    set({ config });
  },
}));

export const S3_PROPERTY_LABELS: Record<S3ObjectProperty, string> = {
  key: 'Object key (full path)',
  bucket: 'Bucket Name',
  file_name: 'File Name',
  file_extension: 'File Extension',
  parent_folder: 'Parent Folder Path',
  s3_uri: 'S3 URI (S3-compatible only)',
  arn: 'ARN (AWS S3 only)',
  object_url: 'Object URL (HTTP/S)',
  size: 'File Size (bytes)',
  etag: 'ETag',
  content_type: 'Content Type (MIME)',
};

export const AVAILABLE_PROPERTIES: S3ObjectProperty[] = [
  'key',
  'bucket',
  'file_name',
  'file_extension',
  'parent_folder',
  's3_uri',
  'arn',
  'object_url',
  'size',
  'etag',
  'content_type',
];
