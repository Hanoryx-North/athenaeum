import { useEffect } from "react"
import { useBackgroundMemoryStore } from "@/stores/background-memory-store"

/** Choose a destination for a new background memory service. */
export function useBackgroundMemory(workspace: string | undefined, ready: boolean): void {
  useEffect(() => {
    if (!ready || !workspace) return
    void useBackgroundMemoryStore.getState().ensure(workspace)
  }, [workspace, ready])
}
