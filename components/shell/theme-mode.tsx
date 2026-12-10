"use client"

import { useEffect, useState } from "react"
import {
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

export const THEME_KEY = "onpush-mode"

export type ThemeChoice = "light" | "dark" | "system"

const CHOICES: ThemeChoice[] = ["light", "dark", "system"]

const LABELS: Record<ThemeChoice, string> = {
  light: "浅色",
  dark: "深色",
  system: "跟随系统",
}

export function isThemeChoice(value: string | null): value is ThemeChoice {
  return value === "light" || value === "dark" || value === "system"
}

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (isThemeChoice(stored)) return stored
  } catch {
    return "light"
  }
  return "light"
}

function resolvedMode(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system" || typeof window === "undefined") return choice === "dark" ? "dark" : "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

export function paintTheme(choice: ThemeChoice) {
  const next = isThemeChoice(choice) ? choice : "light"
  document.documentElement.setAttribute("data-mode", resolvedMode(next))
  document.documentElement.setAttribute("data-mode-choice", next)
}

export function applyTheme(choice: ThemeChoice) {
  const next = isThemeChoice(choice) ? choice : "light"
  paintTheme(next)
  try {
    localStorage.setItem(THEME_KEY, next)
  } catch {
    void next
  }
  window.dispatchEvent(new Event("onpush-mode"))
}

export function ThemeSync() {
  useEffect(() => {
    paintTheme(readThemeChoice())
    const query = window.matchMedia("(prefers-color-scheme: dark)")
    const onScheme = () => {
      if (readThemeChoice() === "system") paintTheme("system")
    }
    const onStorage = () => paintTheme(readThemeChoice())
    query.addEventListener("change", onScheme)
    window.addEventListener("storage", onStorage)
    return () => {
      query.removeEventListener("change", onScheme)
      window.removeEventListener("storage", onStorage)
    }
  }, [])
  return null
}

export function useThemeChoice() {
  const [choice, setChoice] = useState<ThemeChoice>("light")
  useEffect(() => {
    const sync = () => setChoice(readThemeChoice())
    sync()
    window.addEventListener("onpush-mode", sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener("onpush-mode", sync)
      window.removeEventListener("storage", sync)
    }
  }, [])
  return choice
}

export function AppearanceMenu() {
  const choice = useThemeChoice()
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">外观</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={choice}
        onValueChange={(value) => {
          if (isThemeChoice(value)) applyTheme(value)
        }}
      >
        {CHOICES.map((item) => (
          <DropdownMenuRadioItem key={item} value={item}>
            {LABELS[item]}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  )
}
