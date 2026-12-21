import { useState, useEffect, useRef } from "react";
import { S3Object, useExplorerStore } from "../../store/explorerStore";
import { Image as ImageIcon, Loader2 } from "lucide-react";
import { thumbnailBlob, previewLimit, queueThumbnail } from "../../lib/storageReads";

interface ImageThumbnailProps {
  object: S3Object;
  className?: string;
}

export function ImageThumbnail({ object, className }: ImageThumbnailProps) {
  const { selectedBucket, currentPrefix } = useExplorerStore();
  const target = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setUrl(null);
    setLoading(false);
    if (!target.current || !selectedBucket || object.size > previewLimit) return;

    let cancel: (() => void) | undefined;
    let version = 0;
    let localUrl: string | undefined;
    const release = () => {
      cancel?.();
      version++;
      if (localUrl) URL.revokeObjectURL(localUrl);
      localUrl = undefined;
    };
    const observer = new IntersectionObserver(([entry]) => {
      release();
      setUrl(null);
      setLoading(entry.isIntersecting);
      if (!entry.isIntersecting) return;
      const request = version;
      cancel = queueThumbnail(() => thumbnailBlob(selectedBucket, currentPrefix, object)
        .then(blob => {
          if (request !== version) return;
          localUrl = URL.createObjectURL(blob);
          setUrl(localUrl);
        })
        .catch(() => { /* Keep the image icon on read failure. */ })
        .finally(() => {
          if (request === version) setLoading(false);
        }));
    });
    observer.observe(target.current);
    return () => {
      observer.disconnect();
      release();
    };
  }, [object, selectedBucket, currentPrefix]);

  return (
    <span ref={target} className="flex items-center justify-center w-full h-full"
      title={object.size > previewLimit ? "Open Preview to load this large image" : undefined}>
      {loading ? <Loader2 className="animate-spin" /> : url ? (
        <img src={url} alt={object.key} className={className} onError={() => setUrl(null)} />
      ) : <ImageIcon className={className} />}
    </span>
  );
}
