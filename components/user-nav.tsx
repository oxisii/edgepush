"use client"

import { CircleUserRound, LogOut, Settings } from "lucide-react"
import { signOut } from "next-auth/react"
import { useRouter } from "next/navigation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { AppearanceMenu } from "@/components/shell/theme-mode"
import { cn } from "@/lib/utils"

interface UserNavProps {
  user: {
    name?: string | null
    image?: string | null
    username?: string | null
  }
  variant?: "header" | "sidebar"
}

export function UserNav({ user, variant = "header" }: UserNavProps) {
  const router = useRouter()
  const name = user.name || user.username || "未知用户"
  const initials = name?.charAt(0).toUpperCase() || "U"

  function logout() {
    signOut({
      redirect: false,
    })
    router.push("/")
    router.refresh()
  }

  const menu = (
    <>
      <DropdownMenuLabel className="font-normal">
        <div className="flex flex-col space-y-1">
          <p className="text-sm font-medium leading-none">{name}</p>
          {user.username && (
            <p className="text-xs leading-none text-muted-foreground">
              @{user.username}
            </p>
          )}
        </div>
      </DropdownMenuLabel>
      <DropdownMenuItem onClick={() => router.push("/profile")}>
        <CircleUserRound className="mr-2 h-4 w-4" />
        <span>个人设置</span>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => router.push("/settings")}>
        <Settings className="mr-2 h-4 w-4" />
        <span>系统设置</span>
      </DropdownMenuItem>
      <AppearanceMenu />
    </>
  )

  if (variant === "sidebar") {
    return (
      <div className="shell-account">
        <div className="shell-account-menu">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                title={name}
                aria-label={name}
                className="shell-account-btn h-auto w-full min-w-0 justify-start gap-2 rounded-md px-2 py-1.5 font-medium data-[state=open]:bg-kumo-fill-hover"
              >
                <Avatar className="h-7 w-7">
                  <AvatarImage src={user.image || ""} alt={name} />
                  <AvatarFallback className="bg-kumo-recessed text-xs font-semibold">{initials}</AvatarFallback>
                </Avatar>
                <span className="shell-account-name min-w-0 flex-1 truncate text-left text-sm font-medium">
                  {name}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-52"
              align="start"
              side="top"
              forceMount
            >
              {menu}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="shell-logout"
          title="退出登录"
          aria-label="退出登录"
          onClick={logout}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full border border-kumo-hairline bg-card p-0 hover:bg-kumo-fill-hover">
          <Avatar className="h-8 w-8">
            <AvatarImage src={user.image || ""} alt={name} />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={cn("w-56")}
        align="end"
        side="bottom"
        forceMount
      >
        {menu}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={logout}>
          <LogOut className="mr-2 h-4 w-4" />
          <span>退出登录</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
