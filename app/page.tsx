import { getValidSession } from "@/lib/auth-guard"
import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

export default async function Home() {
  const session = await getValidSession()
  redirect(session ? "/endpoints" : "/login")
}
