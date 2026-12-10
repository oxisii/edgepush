import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/onpush-logo.png"
      alt=""
      width={24}
      height={24}
      unoptimized
      aria-hidden
      className={cn("logo-square", className)}
    />
  );
}

function LogoWide({ className }: { className?: string }) {
  return (
    <Image
      src="/onpush-logo.png"
      alt=""
      width={24}
      height={24}
      unoptimized
      aria-hidden
      className={cn("logo-wide h-6 w-6", className)}
    />
  );
}

export function Logo({
  href = "/",
  className,
  showWordmark = true,
  title,
  expandIcon,
  onClick,
}: {
  href?: string;
  className?: string;
  showWordmark?: boolean;
  title?: string;
  expandIcon?: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <Link
      href={href}
      title={title}
      onClick={onClick}
      className={cn("inline-flex min-w-0 max-w-full items-center gap-2", className)}
    >
      <LogoWide className="shrink-0" />
      <LogoMark />
      {expandIcon ? <span className="brand-expand">{expandIcon}</span> : null}
      {showWordmark && (
        <span className="logo-wordmark truncate text-kumo-text-brand">OnPush</span>
      )}
    </Link>
  );
}
