import { cn } from "@/lib/utils";

export function EmptyScreen({
  icon,
  headline,
  description,
  button,
  className,
}: {
  icon?: React.ReactNode;
  headline: string;
  description?: string;
  button?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-kumo-hairline bg-card px-4 py-10 text-center sm:min-h-[240px] sm:px-6 sm:py-12",
        className,
      )}
    >
      {icon ? (
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-md bg-kumo-recessed text-muted-foreground">
          {icon}
        </div>
      ) : null}
      <h2 className="kumo-title-section">{headline}</h2>
      {description ? (
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">{description}</p>
      ) : null}
      {button ? <div className="mt-6">{button}</div> : null}
    </div>
  );
}

export function EmptyPanel({ text, className }: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        "kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground",
        className,
      )}
    >
      {text}
    </div>
  );
}
