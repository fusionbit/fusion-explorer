import { cn } from "../../lib/utils";

export function FusionLogo({ className }: { className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}fusion-logo.png`}
      width={288}
      height={240}
      alt=""
      className={cn("block h-auto shrink-0", className)}
    />
  );
}

interface FusionLoadingProps {
  label: string;
  compact?: boolean;
}

export function FusionLoading({ label, compact = false }: FusionLoadingProps) {
  if (compact) {
    return (
      <span role="status" className="inline-flex">
        <FusionLogo className="fusion-logo-in-motion w-5" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-sm text-slate-600">
      <div className="grid size-12 place-items-center rounded-xl bg-blue-50 ring-1 ring-blue-100">
        <FusionLogo className="fusion-logo-in-motion w-7" />
      </div>
      <span>{label}</span>
    </div>
  );
}
