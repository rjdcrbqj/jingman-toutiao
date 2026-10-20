import { useEffect, useMemo } from "react"
import { useMedia } from "react-use"
import { useAccount } from "./useAccount"

export type ColorScheme = "dark" | "light" | "auto"
export function useDark() {
  const { preferences, updatePreferences } = useAccount()
  const prefersDarkMode = useMedia("(prefers-color-scheme: dark)", false)
  const isDark = useMemo(() => preferences.theme === "auto" ? prefersDarkMode : preferences.theme === "dark", [preferences.theme, prefersDarkMode])
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark)
  }, [isDark])
  const setDark = (theme: ColorScheme) => {
    void updatePreferences({ theme })
  }
  const toggleDark = () => setDark(isDark ? "light" : "dark")
  return { isDark, setDark, toggleDark }
}
