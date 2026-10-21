import { useEffect, useState } from "react"
import { readTopics, validateTopicSettings, writeTopics } from "@shared/topic"
import type { TopicSettings } from "@shared/topic"

export function useTopics() {
  const [settings, setSettings] = useState(() => readTopics(localStorage))
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === "jingman-topic-settings-v1") setSettings(readTopics(localStorage))
    }
    window.addEventListener("storage", changed)
    return () => window.removeEventListener("storage", changed)
  }, [])
  const save = (next: TopicSettings) => {
    const validated = validateTopicSettings(next)
    writeTopics(localStorage, validated)
    setSettings(validated)
  }
  const deactivate = () => {
    if (!settings.activeId) return
    const next = { ...settings }
    delete next.activeId
    save(next)
  }
  return { settings, save, deactivate }
}
