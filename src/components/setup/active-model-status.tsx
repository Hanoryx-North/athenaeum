import { useRef, useState } from "react"
import { CheckCircle2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useWikiStore } from "@/stores/wiki-store"
import { resolveTaskLlmConfig } from "@/lib/llm-task-routing"
import { testLlmFunction, type ProviderTestResult } from "@/lib/connection-tests"
import { hasUsableLlm } from "@/lib/has-usable-llm"

export function ActiveModelStatus() {
  const state = useWikiStore()
  const config = resolveTaskLlmConfig("ingest", state.llmConfig, state.providerConfigs, state.taskModelRouting, state.projectLlmOverride, state.customLlmPresets)
  // Keep the config in memory only; it can contain credentials. A result belongs
  // to exactly the config tested and disappears as soon as that config changes.
  const identity = JSON.stringify(config)
  const currentIdentity = useRef(identity)
  currentIdentity.current = identity
  const [running, setRunning] = useState(false)
  const [tested, setTested] = useState<{ identity: string; result: ProviderTestResult } | null>(null)
  const result = !running && tested?.identity === identity ? tested.result : null
  const configured = !!config.model.trim() && hasUsableLlm(config)

  async function verify() {
    setRunning(true)
    try {
      const result = await testLlmFunction(config)
      if (currentIdentity.current === identity) setTested({ identity, result })
    } catch (cause) {
      if (currentIdentity.current === identity) setTested({ identity, result: { ok: false, message: cause instanceof Error ? cause.message : String(cause) } })
    } finally { setRunning(false) }
  }

  return (
    <section className="space-y-3 border-b pb-4" aria-label="API ingest connection">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="font-medium">API ingest connection</p><p className="mt-1 text-sm text-muted-foreground">{configured
          ? `${config.provider} · ${config.model}` : hasUsableLlm(config) ? "Choose a model below." : "Add the provider’s API key to use this connection."}</p></div>
        {configured && <Button variant="outline" disabled={running} onClick={() => void verify()}>{running ? <Loader2 className="h-4 w-4 animate-spin" /> : result?.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : null}{running ? "Checking…" : "Test API connection"}</Button>}
      </div>
      {result && <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"}>{result.ok ? "Connected." : result.message}</p>}
    </section>
  )
}
