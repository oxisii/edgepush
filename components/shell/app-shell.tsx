"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { KeyRound, LayoutGrid } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { UserNav } from "@/components/user-nav";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/admin/endpoints", label: "接口", icon: KeyRound },
  { href: "/admin/channels", label: "渠道", icon: LayoutGrid },
];

interface AppShellProps {
  user?: {
    name?: string | null;
    image?: string | null;
    username?: string | null;
  } | null;
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-canvas">
      <header className="kumo-mobile-topbar sticky top-0 z-40 flex h-12 items-center gap-1 bg-canvas px-3 sm:gap-2 sm:px-4 md:px-6">
        <Logo href="/admin/endpoints" className="mr-2 shrink-0 sm:mr-4" />
        <nav className="flex items-center gap-0.5 sm:gap-1">
          {NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[15px]",
                  active
                    ? "bg-kumo-info-tint/45 font-semibold text-foreground"
                    : "font-medium text-muted-foreground hover:bg-kumo-fill-hover hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        {user ? (
          <div className="ml-auto shrink-0">
            <UserNav user={user} />
          </div>
        ) : null}
      </header>
      <main className="mx-auto w-full min-w-0 max-w-[1120px] flex-1 px-3 py-5 sm:px-4 sm:py-6 md:px-8 md:py-7">
        {children}
      </main>
    </div>
  );
}
