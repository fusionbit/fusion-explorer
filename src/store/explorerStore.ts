import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface S3Bucket {
  name: string;
  creation_date: string | null;
}

export interface S3Object {
  key: string;
  size: number;
  last_modified: string;
  e_tag: string;
  storage_class: string;
  is_folder: boolean;
}

interface ExplorerState {
  buckets: S3Bucket[];
  selectedBucket: string | null;
  currentPrefix: string;
  objects: S3Object[];
  isLoading: boolean;
  error: string | null;
  viewMode: 'list' | 'grid';
  selectedObjects: Set<string>;
  searchQuery: string;
  favoriteBuckets: string[];
  loadPreviews: boolean;

  setBuckets: (buckets: S3Bucket[]) => void;
  setSelectedBucket: (bucket: string | null) => void;
  setCurrentPrefix: (prefix: string) => void;
  setObjects: (objects: S3Object[]) => void;
  setIsLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setViewMode: (mode: 'list' | 'grid') => void;
  setSearchQuery: (query: string) => void;
  toggleFavoriteBucket: (bucket: string) => void;
  setLoadPreviews: (load: boolean) => void;

  toggleObjectSelection: (key: string, multi?: boolean) => void;
  selectAllObjects: () => void;
  clearSelection: () => void;

  navigateUp: () => void;
  resetSession: () => void;
}

export const useExplorerStore = create<ExplorerState>()(
  persist(
    (set, get) => ({
      buckets: [],
      selectedBucket: null,
      currentPrefix: '',
      objects: [],
      isLoading: false,
      error: null,
      viewMode: 'list',
      selectedObjects: new Set(),
      searchQuery: '',
      favoriteBuckets: [],
      loadPreviews: false,

      setBuckets: (buckets) => set({ buckets }),
      setSelectedBucket: (bucket) => set({
        selectedBucket: bucket,
        currentPrefix: '',
        objects: [],
        selectedObjects: new Set(),
        searchQuery: ''
      }),
      setCurrentPrefix: (prefix) => set((state) => ({
        currentPrefix: prefix,
        objects: prefix === state.currentPrefix ? state.objects : [],
        selectedObjects: new Set(),
        searchQuery: ''
      })),
      setObjects: (objects) => set({ objects }),
      setIsLoading: (isLoading) => set({ isLoading }),
      setError: (error) => set({ error }),
      setViewMode: (viewMode) => set({ viewMode }),
      setSearchQuery: (searchQuery) => set({ searchQuery }),
      setLoadPreviews: (loadPreviews) => set({ loadPreviews }),

      toggleFavoriteBucket: (bucket: string) => set((state) => {
        const isFav = state.favoriteBuckets.includes(bucket);
        return {
          favoriteBuckets: isFav
            ? state.favoriteBuckets.filter(b => b !== bucket)
            : [...state.favoriteBuckets, bucket]
        };
      }),

      toggleObjectSelection: (key: string, multi = false) => {
        set((state) => {
          const newSelection = new Set(multi ? state.selectedObjects : []);
          if (newSelection.has(key)) {
            newSelection.delete(key);
          } else {
            newSelection.add(key);
          }
          return { selectedObjects: newSelection };
        });
      },

      selectAllObjects: () => {
        set((state) => ({
          selectedObjects: new Set(state.objects.map(obj => obj.key))
        }));
      },

      clearSelection: () => {
        set({ selectedObjects: new Set() });
      },

      resetSession: () => set({
        buckets: [],
        selectedBucket: null,
        currentPrefix: '',
        objects: [],
        selectedObjects: new Set(),
        searchQuery: '',
        error: null,
        isLoading: false,
      }),

      navigateUp: () => {
        const { currentPrefix } = get();
        if (!currentPrefix) return;

        const segments = currentPrefix.split('/').filter(Boolean);
        segments.pop();

        const newPrefix = segments.length > 0 ? segments.join('/') + '/' : '';
        set({
          currentPrefix: newPrefix,
          objects: [],
          selectedObjects: new Set()
        });
      }
    }),
    {
      name: 's3-explorer-storage',
      partialize: (state) => ({
        favoriteBuckets: state.favoriteBuckets,
        viewMode: state.viewMode,
        loadPreviews: state.loadPreviews
      }),
    }
  )
);
