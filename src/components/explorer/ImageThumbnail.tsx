import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { S3Object, useExplorerStore } from "../../store/explorerStore";
import { Image as ImageIcon, Loader2 } from "lucide-react";

interface ImageThumbnailProps {
  object: S3Object;
  className?: string;
}

export function ImageThumbnail({ object, className }: ImageThumbnailProps) {
  const { selectedBucket, currentPrefix, loadPreviews } = useExplorerStore();
  const [url, setUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);

  const isImage = () => {
    if (object.is_folder) return false;
    const ext = object.key.split('.').pop()?.toLowerCase() || '';
    return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext);
  };

  useEffect(() => {
    let isMounted = true;

    async function loadThumbnail() {
      if (!loadPreviews || !isImage() || !selectedBucket) {
        setUrl(null);
        return;
      }

      setIsLoading(true);
      setError(false);

      try {
        const presignedUrl = await invoke<string>("generate_presigned_url", {
          bucket: selectedBucket,
          key: currentPrefix + object.key,
          expiresInSecs: 3600 // 1 hour
        });
        
        if (isMounted) {
          setUrl(presignedUrl);
        }
      } catch (err) {
        console.error("Failed to load thumbnail:", err);
        if (isMounted) setError(true);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadThumbnail();

    return () => {
      isMounted = false;
    };
  }, [object.key, selectedBucket, currentPrefix, loadPreviews]);

  if (!loadPreviews || !isImage()) {
    return <ImageIcon className={className} />;
  }

  if (isLoading) {
    return <Loader2 className={`animate-spin ${className}`} />;
  }

  if (error || !url) {
    return <ImageIcon className={className} />;
  }

  return (
    <img 
      src={url} 
      alt={object.key} 
      className={`object-cover ${className}`}
      onError={() => setError(true)}
    />
  );
}
