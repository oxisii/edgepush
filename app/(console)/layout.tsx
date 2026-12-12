import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { getTimezone } from "@/lib/timezone"
import { TimezoneProvider } from "@/components/providers/timezone-provider"
import { AppShell } from "@/components/shell/app-shell"

export const dynamic = "force-dynamic"

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  const timezone = await getTimezone(getDb())

  return (
    <AppShell user={session?.user}>
      <TimezoneProvider timezone={timezone}>
        {children}
      </TimezoneProvider>
    </AppShell>
  );
}
