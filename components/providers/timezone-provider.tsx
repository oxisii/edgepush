"use client"

import { createContext, useContext } from "react"
import { DEFAULT_TIMEZONE, setActiveTimezone } from "@/lib/timezone"

const TimezoneContext = createContext<string>(DEFAULT_TIMEZONE)

export function TimezoneProvider({
  timezone,
  children,
}: {
  timezone: string
  children: React.ReactNode
}) {
  setActiveTimezone(timezone)
  return <TimezoneContext.Provider value={timezone}>{children}</TimezoneContext.Provider>
}

export function useAppTimezone(): string {
  return useContext(TimezoneContext)
}
