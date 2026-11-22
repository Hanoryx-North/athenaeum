import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { readMemoryActivity, useBackgroundMemoryStore, type MemoryActivity } from "@/stores/background-memory-store"
import { DEFAULT_CODEX_MODEL } from "@/stores/chatgpt-store"

const operations: Record<string, string> = {
  "service.started": "Service started",
  "memory.configured": "Ingest model saved",
  "codex.turn_queued": "Codex turn queued",
  "codex.start": "Codex started",
  "codex.read_failed": "Codex connection failed",
  "text.queued": "Text queued",
  "wiki.mcp.start": "Wiki bridge started",
  "wiki.tool": "Wiki tool called",
  "model.request": "Model requested",
  "model.usage": "Tokens reported",
  "job.completed": "Ingest completed",
  "job.failed": "Ingest failed",
}

function DeveloperLog({ workspace }: { workspace: string }) {
  const [open, setOpen] = useState(false)
  const [events, setEvents] = useState<MemoryActivity[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    const refresh = () => {
      void readMemoryActivity(workspace).then(entries => {
        if (active) { setEvents(entries); setError(false) }
      }).catch(() => { if (active) setError(true) })
    }
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => { active = false; clearInterval(timer) }
  }, [open, workspace])
  return <details className="border-t pt-3" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Developer log</summary>
    {open && <div className="mt-2 max-h-64 overflow-y-auto">
      {error ? <p role="alert" className="text-sm text-destructive">Could not load the developer log.</p>
        : !events?.length ? <p className="text-sm text-muted-foreground">{events ? "No activity yet." : "Loading…"}</p>
        : <ul className="divide-y" aria-label="Background activity">{events.map((entry, index) => {
          const detail = [entry.backend === "chatgpt" ? "ChatGPT" : entry.backend === "api" ? "Provider API" : null,
            entry.model, entry.command, entry.tool, entry.message, entry.failureOperation || entry.failureStage,
            entry.failureCode, entry.proposed === undefined ? null : `${entry.proposed} proposals`,
            entry.inputTokens === undefined ? null : `${entry.inputTokens.toLocaleString()} in / ${entry.outputTokens?.toLocaleString()} out`].filter(Boolean).join(" · ")
          return <li key={`${entry.time}-${index}`} className="grid grid-cols-[auto_1fr] items-start gap-3 py-2 text-xs">
            <time dateTime={entry.time} title={new Date(entry.time).toLocaleString()} className="tabular-nums text-muted-foreground">{new Date(entry.time).toLocaleTimeString()}</time>
            <span className="min-w-0 break-words">{operations[entry.operation] || entry.operation}{detail && <span className="block text-muted-foreground">{detail}</span>}</span>
          </li>
        })}</ul>}
    </div>}
  </details>
}

export function BackgroundMemory({ workspace }: { workspace: string }) {
  const { status, busy, error, refresh, configure, run } = useBackgroundMemoryStore()
  const savedModel = status?.settings.model ?? DEFAULT_CODEX_MODEL
  const [model, setModel] = useState(savedModel)
  useEffect(() => { setModel(savedModel) }, [savedModel])
  useEffect(() => {
    void refresh(workspace)
    const interval = setInterval(() => void refresh(workspace), 15000)
    return () => clearInterval(interval)
  }, [workspace, refresh])
  const pending = status?.pending ?? 0
  const failed = status?.jobs.find(job => job.status === "failed")
  const latest = status?.jobs[0]
  const statusText = !status ? "Connecting to the service…" : status.error ? null : !status.active
    ? "Capture is disabled in the agent configuration." : status.state === "running"
      ? "Processing" : pending ? `${pending} queued` : "Collecting completed turns"
  return <section className="space-y-4 border-t pt-6" aria-labelledby="background-memory-title">
    <div>
      <h2 id="background-memory-title" className="text-lg font-medium">Background memory</h2>
      {statusText && !error && <p role="status" className="mt-1 text-sm text-muted-foreground">{statusText}</p>}
    </div>
    <form className="flex max-w-md flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault()
      void configure(workspace, model, status?.settings.wikiRoot)
    }}>
      <div className="min-w-40 flex-1 space-y-1.5">
        <Label htmlFor="background-memory-model">Ingest model</Label>
        <Input id="background-memory-model" value={model} maxLength={100} onChange={event => setModel(event.target.value)} />
      </div>
      <Button type="submit" variant="outline" disabled={busy || !status || !model.trim() || model.trim() === savedModel}>Save ingest model</Button>
    </form>
    {(error || status?.error || (latest === failed && failed)) &&
      <p role="alert" className="text-sm text-destructive">{error || status?.error || `Ingest failed${failed?.model ? ` with ${failed.model}` : ""}. Open the developer log for details.`}</p>}
    {pending > 0 && <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(workspace)}>Process queue</Button>}
    <DeveloperLog workspace={workspace} />
  </section>
}
