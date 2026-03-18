import { File, Image, FileText, FileJson, Video, Music, Archive, Code } from "lucide-react";

export function getFileIcon(filename: string, className?: string) {
  const ext = filename.split('.').pop()?.toLowerCase();
  
  switch (ext) {
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'gif':
    case 'svg':
    case 'webp':
      return <Image className={className} />;
      
    case 'pdf':
    case 'txt':
    case 'md':
    case 'csv':
      return <FileText className={className} />;
      
    case 'json':
      return <FileJson className={className} />;
      
    case 'mp4':
    case 'mov':
    case 'avi':
      return <Video className={className} />;
      
    case 'mp3':
    case 'wav':
      return <Music className={className} />;
      
    case 'zip':
    case 'tar':
    case 'gz':
    case 'rar':
      return <Archive className={className} />;
      
    case 'js':
    case 'ts':
    case 'jsx':
    case 'tsx':
    case 'py':
    case 'rs':
    case 'html':
    case 'css':
      return <Code className={className} />;
      
    default:
      return <File className={className} />;
  }
}
