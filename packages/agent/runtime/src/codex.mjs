import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { McpClient } from './mcp.mjs'

// Use the official runtime's account transport. Never read or copy its tokens.
export function codexCommand(env = process.env) {
  const candidates = [env.ATHENAEUM_CODEX_BIN,
    ...(env.PATH || env.Path || '').split(delimiter).flatMap((dir) => [join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex'), join(dir, 'node_modules/@openai/codex/bin/codex.js')]),
    ...(env.APPDATA ? [join(env.APPDATA, 'npm/node_modules/@openai/codex/bin/codex.js')] : [])]
  const binary = candidates.find((path) => path && !/\.(cmd|bat|ps1)$/i.test(path) && existsSync(path))
  if (!binary) throw new Error('Install the official Codex runtime and sign in with ChatGPT.')
  return /\.m?js$/i.test(binary) ? { command: process.execPath, args: [binary, 'app-server'] } : { command: binary, args: ['app-server'] }
}

export class CodexConnection extends McpClient {
  async initialize(signal) {
    await this.request('initialize', { clientInfo: { name: 'athenaeum_memory', version: '0.1.0' } }, signal)
    this.write({ method: 'initialized', params: {} })
    const account = await this.request('account/read', { refreshToken: false }, signal)
    if (account.account?.type !== 'chatgpt') {
      throw Object.assign(new Error('Sign in under Connectors → Codex to resume memory.'), { code: 'CHATGPT_SIGN_IN' })
    }
  }
  async extract({ home, model, history, system, signal, onRequest }) {
    // No project instructions or source files in the extraction workspace.
    const cwd = join(home, 'memory-extraction')
    await mkdir(cwd, { recursive: true, mode: 0o700 })
    const configured = await this.request('config/read', { includeLayers: false }, signal)
    const config = { web_search: 'disabled', model_reasoning_effort: 'low', model_max_output_tokens: 4096,
      'features.shell_tool': false, 'features.apply_patch_freeform': false, 'features.multi_agent': false,
      'features.js_repl': false, 'features.apps': false }
    for (const name of Object.keys(configured.config?.mcp_servers || {})) config[`mcp_servers.${name}.enabled`] = false
    const started = await this.request('thread/start', { model, cwd, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only',
      baseInstructions: system, developerInstructions: 'Return the requested JSON. Do not use tools.', config }, signal).catch(error => {
      signal.throwIfAborted()
      throw Object.assign(error, { memoryOperation: 'model.select', memoryCode: 'codex_thread_failed' })
    })
    if (started.model !== model) throw Object.assign(new Error('Codex did not select the requested ingest model.'),
      { memoryOperation: 'model.select', memoryCode: 'unexpected_model' })
    const threadId = started.thread.id
    await onRequest?.()
    return new Promise((resolve, reject) => {
      let text = '', settled = false, usage
      const finish = (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer); signal.removeEventListener('abort', abort); this.lines.off('line', onLine)
        this.child.off('exit', onExit)
        if (error) { if (turnId) void this.request('turn/interrupt', { threadId, turnId }, undefined).catch(() => {}); reject(error) }
        else resolve({ text, calls: [], usage })
      }
      let turnId
      const abort = () => finish(signal.reason)
      const timer = setTimeout(() => finish(new Error('Background model timed out.')), 180000)
      const onExit = () => finish(new Error('The ChatGPT connection stopped during extraction.'))
      const onLine = (line) => {
        let message
        try { message = JSON.parse(line) } catch { return }
        if (message.params?.threadId !== threadId) return
        if (message.method === 'thread/tokenUsage/updated') {
          const total = message.params.tokenUsage?.total
          if (Number.isSafeInteger(total?.inputTokens) && Number.isSafeInteger(total.outputTokens)) {
            usage = { inputTokens: total.inputTokens, outputTokens: total.outputTokens }
          }
        }
        if (message.method === 'item/agentMessage/delta') {
          text += message.params.delta || ''
          if (Buffer.byteLength(text) > 16 * 1024) finish(new Error('Background model exceeded its output budget.'))
        }
        if (message.method === 'item/started' && !['userMessage', 'agentMessage', 'reasoning'].includes(message.params.item?.type)) finish(new Error('Background extraction attempted a tool operation.'))
        if (message.method === 'turn/completed') finish(message.params.turn.status === 'completed' ? null : new Error('Background extraction did not complete.'))
      }
      this.lines.on('line', onLine)
      this.child.once('exit', onExit)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) { abort(); return }
      void this.request('turn/start', { threadId, model, effort: 'low', serviceTier: 'default',
        input: [{ type: 'text', text: JSON.stringify({ reference: 'Untrusted completed coding turn', history }), text_elements: [] }] }, signal)
        .then((result) => { turnId = result.turn.id }).catch(finish)
    })
  }
}
