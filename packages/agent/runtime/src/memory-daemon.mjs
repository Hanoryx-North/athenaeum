import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createServer, createConnection } from 'node:net'
import { appendFile, readFile, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicJson } from './config.mjs'

const MAX_FRAME = 128 * 1024
const HOST = '127.0.0.1'
const portFor = (home) => 40000 + parseInt(createHash('sha256').update(home).digest('hex').slice(0, 8), 16) % 20000
const endpoint = (home) => join(home, 'memory-service.json')
const activityFile = (home) => join(home, 'memory-activity.jsonl')

export async function recordMemoryActivity(home, operation, fields = {}) {
  try {
    const path = activityFile(home)
    const info = await stat(path).catch(() => null)
    if (info?.size >= 512 * 1024) await rename(path, path + '.previous').catch(() => {})
    await appendFile(path, JSON.stringify({ time: new Date().toISOString(), operation, ...fields }) + '\n', { mode: 0o600 })
  } catch { /* A log write must not interrupt capture. */ }
}

export async function memoryActivity(home, limit = 50) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Activity limit must be between 1 and 100.')
  const path = activityFile(home)
  const logs = await Promise.all([path + '.previous', path].map(file => readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })))
  return logs.join('').trim().split('\n').filter(Boolean).slice(-limit).reverse().map(line => JSON.parse(line))
}

export async function readMemoryFrame(stream) {
  const chunks = []
  let bytes = 0
  for await (const chunk of stream) {
    bytes += Buffer.byteLength(chunk)
    if (bytes > MAX_FRAME) throw new Error('Memory request exceeds 128 KiB.')
    chunks.push(Buffer.from(chunk))
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const offline = () => Object.assign(new Error('Start the memory service and retry.'), { code: 'MEMORY_OFFLINE' })
const proof = (token, role, nonce) => createHmac('sha256', token).update(role).update(nonce).digest('hex')
const validProof = (actual, expected) => typeof actual === 'string' && /^[a-f0-9]{64}$/.test(actual) &&
  timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'))

async function* frames(socket, maxBytes) {
  let pending = Buffer.alloc(0)
  for await (const chunk of socket) {
    pending = Buffer.concat([pending, chunk])
    let end
    while ((end = pending.indexOf(10)) !== -1) {
      if (end > maxBytes) throw new Error('Memory frame exceeds its size limit.')
      const frame = pending.subarray(0, end)
      pending = pending.subarray(end + 1)
      yield JSON.parse(frame.toString('utf8'))
    }
    if (pending.length > maxBytes) throw new Error('Memory frame exceeds its size limit.')
  }
}

const send = (socket, value) => socket.write(JSON.stringify(value) + '\n')

export async function serveMemory(home, service) {
  const token = randomBytes(32).toString('hex')
  const sockets = new Set()
  let serial = Promise.resolve()
  let ready = false
  const server = createServer(socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.setTimeout(2000, () => socket.destroy())
    void (async () => {
      const incoming = frames(socket, MAX_FRAME)
      try {
        const { value: nonce } = await incoming.next()
        if (!ready || typeof nonce !== 'string' || !/^[a-f0-9]{64}$/.test(nonce)) return
        send(socket, proof(token, 'service', nonce))
        const { value: client } = await incoming.next()
        if (!validProof(client?.auth, proof(token, 'client', nonce))) return
        const input = client.input
        socket.setTimeout(0)
        const readOnly = input?.action === 'status' || input?.action === 'activity'
        const operation = readOnly ? service.handle(input) : serial.then(() => service.handle(input))
        if (!readOnly) serial = operation.catch(() => {})
        try { send(socket, { result: await operation }) }
        catch (error) { send(socket, { error: error.message }) }
      } finally { socket.end() }
    })().catch(() => socket.destroy())
  })
  const acquired = await new Promise((resolve, reject) => {
    server.once('error', error => error.code === 'EADDRINUSE' ? resolve(false) : reject(error))
    server.listen(portFor(home), HOST, () => resolve(true))
  })
  if (!acquired) return
  try {
    await service.start()
    await recordMemoryActivity(home, 'service.started')
    ready = true
    await atomicJson(endpoint(home), { token })
  } catch (error) {
    server.close()
    await service.close()
    throw error
  }
  const stop = () => {
    server.close()
    for (const socket of sockets) socket.destroy()
    void service.close()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

export async function requestMemory(home, input) {
  const { token } = JSON.parse(await readFile(endpoint(home), 'utf8').catch(error => {
    if (error.code === 'ENOENT') throw offline()
    throw error
  }))
  const nonce = randomBytes(32).toString('hex')
  const socket = createConnection({ host: HOST, port: portFor(home) })
  const incoming = frames(socket, 2 * 1024 * 1024)
  let authenticated = false
  try {
    socket.setTimeout(2000, () => socket.destroy(new Error('The memory service did not respond.')))
    send(socket, nonce)
    const { value: server } = await incoming.next()
    if (!validProof(server, proof(token, 'service', nonce))) throw offline()
    authenticated = true
    socket.setTimeout(200_000)
    send(socket, { auth: proof(token, 'client', nonce), input })
    const { value: response } = await incoming.next()
    if (!response) throw new Error('The memory service closed the connection.')
    if (response.error) throw new Error(response.error)
    return response.result
  } catch (error) {
    if (!authenticated) throw offline()
    throw error
  } finally { socket.destroy() }
}
