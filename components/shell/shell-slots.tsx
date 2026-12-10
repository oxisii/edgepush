"use client"

import { createContext, useContext } from "react"

export type ShellSlots = {
  title: HTMLElement | null
  actions: HTMLElement | null
}

const ShellSlotsContext = createContext<ShellSlots | null>(null)

export function ShellSlotsProvider({
  value,
  children,
}: {
  value: ShellSlots
  children: React.ReactNode
}) {
  return <ShellSlotsContext.Provider value={value}>{children}</ShellSlotsContext.Provider>
}

export function useShellSlots() {
  return useContext(ShellSlotsContext)
}
