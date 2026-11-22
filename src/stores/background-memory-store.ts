import { create } from "zustand"
import { invoke } from "@tauri-apps/api/core"

export interface BackgroundMemorySettings {
  enabled: boolean
  includeCodex: boolean
  model: string
  wikiRoot?: string
}
interface MemoryJob {
  id: string
  status: string
  source?: string
  model?: string
  proposed?: string[]
  failureStage?: string
  outcome?: string
  extraction?: {
    completedChunks?: number
    totalChunks?: number
    coverage?: { truncated: boolean }
  }
}
interface MemoryStatus {
  settings: BackgroundMemorySettings
  state: "idle" | "running"
  jobs: MemoryJob[]
  pending: number
  error: string | null
  lastRunAt: string | null
  active?: boolean
}
export interface MemoryActivity {
  time: string
  operation: string
  command?: string
  tool?: string
  source?: string
  model?: string
  backend?: string
  outcome?: string
  inputTokens?: number
  outputTokens?: number
  proposed?: number
  failureStage?: string
  failureOperation?: string
  failureCode?: string
  message?: string
}
interface BackgroundMemoryState {
  status: MemoryStatus | null
  busy: boolean
  error: string | null
  refresh: (workspace: string) => Promise<void>
  ensure: (workspace: string) => Promise<void>
  configure: (workspace: string, model: string, wikiRoot?: string) => Promise<boolean>
  run: (workspace: string) => Promise<void>
}
export function readMemoryActivity(workspace: string, limit = 50): Promise<MemoryActivity[]> {
  return invoke("background_memory", { projectPath: workspace, action: "activity", limit })
}
let generation = 0
export const useBackgroundMemoryStore = create<BackgroundMemoryState>((set, get) => {
  const request = async (workspace: string, action: string, settings?: BackgroundMemorySettings) => {
    if (get().busy && action === "status") return false
    const version = ++generation
    set({ busy: true, error: null })
    try {
      const status = await invoke<MemoryStatus>("background_memory", { projectPath: workspace, action,
        ...(settings ? { settings } : {}) })
      if (version === generation) set({ status })
      return true
    } catch (error) {
      if (version === generation) set({ error: error instanceof Error ? error.message : String(error) })
      return false
    } finally { if (version === generation) set({ busy: false }) }
  }
  return {
    status: null, busy: false, error: null,
    refresh: async (workspace) => { await request(workspace, "status") },
    ensure: async (workspace) => { await request(workspace, "ensure") },
    configure: (workspace, model, wikiRoot = workspace) => request(workspace, "configure", { enabled: true, includeCodex: true, model, wikiRoot }),
    run: async (workspace) => { await request(workspace, "run") },
  }
})
