import bytes from "bytes";
import { format } from "date-fns";

export function formatBytes(size: number): string {
  if (size === 0) return "—";
  return bytes(size, { decimalPlaces: 1 }) || "—";
}

export function formatDate(timestampStr: string | number): string {
  if (!timestampStr) return "—";

  try {
    // timestampStr is assumed to be milliseconds
    const timestamp = typeof timestampStr === 'string' ? parseInt(timestampStr, 10) : timestampStr;
    const date = new Date(timestamp);
    return format(date, "MMM d, yyyy HH:mm");
  } catch (e) {
    return "—";
  }
}
