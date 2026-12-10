import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { invoke } from "@tauri-apps/api/core";
import { S3Object, useExplorerStore } from "../../store/explorerStore";
import { AlertCircle } from "lucide-react";
import { FusionLoading } from "../ui/fusion-logo";

interface FilePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  object: S3Object | null;
}

export function FilePreviewDialog({ open, onOpenChange, object }: FilePreviewDialogProps) {
  const { selectedBucket, currentPrefix } = useExplorerStore();
  const [url, setUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);

  const getFileType = (key: string) => {
    const ext = key.split('.').pop()?.toLowerCase() || '';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
    if (['mp4', 'webm', 'ogg', 'mov'].includes(ext)) return 'video';
    if (['mp3', 'wav', 'ogg'].includes(ext)) return 'audio';
    if (['pdf'].includes(ext)) return 'pdf';
    if (['txt', 'json', 'csv', 'md', 'js', 'ts', 'jsx', 'tsx', 'html', 'css', 'py', 'rs'].includes(ext)) return 'text';
    return 'unknown';
  };

  useEffect(() => {
    if (!open || !object || !selectedBucket) {
      setUrl(null);
      setTextContent(null);
      setError(null);
      return;
    }

    const type = getFileType(object.key);
    if (type === 'unknown') {
      setError("Preview not supported for this file type.");
      return;
    }

    async function fetchPreview() {
      setIsLoading(true);
      setError(null);
      try {
        // Generate a 1-hour presigned URL
        const presignedUrl = await invoke<string>("generate_presigned_url", {
          bucket: selectedBucket,
          key: currentPrefix + object!.key,
          expiresInSecs: 3600
        });
        
        setUrl(presignedUrl);

        if (type === 'text') {
          const response = await fetch(presignedUrl);
          if (!response.ok) throw new Error("Failed to fetch text content");
          const text = await response.text();
          setTextContent(text);
        }

      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoading(false);
      }
    }

    fetchPreview();
  }, [open, object, selectedBucket, currentPrefix]);

  if (!object) return null;

  const fileType = getFileType(object.key);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="truncate" title={object.key}>{object.key}</DialogTitle>
          <DialogDescription>
            Previewing {fileType} file
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-auto min-h-[300px] flex items-center justify-center bg-gray-50 rounded-md border relative">
          {isLoading && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/50 z-10">
              <FusionLoading label="Loading preview…" />
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center text-red-500 gap-2 p-4 text-center">
              <AlertCircle className="h-8 w-8" />
              <p>{error}</p>
            </div>
          )}

          {!isLoading && !error && url && (
            <div className="w-full h-full flex items-center justify-center p-4">
              {fileType === 'image' && (
                <img src={url} alt={object.key} className="max-w-full max-h-full object-contain" />
              )}
              
              {fileType === 'video' && (
                <video src={url} controls className="max-w-full max-h-full" />
              )}
              
              {fileType === 'audio' && (
                <audio src={url} controls className="w-full max-w-md" />
              )}
              
              {fileType === 'pdf' && (
                <iframe src={url} className="w-full h-[70vh] border-0" title={object.key} />
              )}

              {fileType === 'text' && textContent !== null && (
                <div className="w-full h-[70vh] text-left">
                  <pre className="p-4 bg-white border rounded-md h-full overflow-auto text-sm font-mono text-gray-800 whitespace-pre-wrap break-all">
                    {textContent}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
