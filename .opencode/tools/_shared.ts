/**
 * Shared worker registry, lifecycle management, and task persistence.
 *
 * Features:
 *   1. Worker lifecycle (start/stop/health)
 *   2. Worker logs (stdout/stderr -> log files)
 *   3. PID persistence (workspace, not /tmp)
 *   4. Task timeout + retry
 *   5. Graceful shutdown (dispose API)
 *   6. Task persistence (.swarm/tasks.jsonl)
 *   7. Git worktree isolation (optional)
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, appendFileSync } from "fs"
import { execSync } from "child_process"

// --- Configuration -----------------------------------------------------------

const MODEL = { providerID: "opencode", modelID: "big-pickle" }
const SWARM_DIR = "/mnt/workspace/opencode-swarm"
const SWARM_STATE_DIR = `${SWARM_DIR}/.swarm`
const PID_FILE = `${SWARM_STATE_DIR}/pids.json`
const TASKS_FILE = `${SWARM_STATE_DIR}/tasks.jsonl`
const PLANS_DIR = `${SWARM_STATE_DIR}/plans`
const LOG_DIR = `${SWARM_DIR}/logs`
const WORKER_BASE_DIR = `${SWARM_DIR}/workers`
const DEFAULT_TASK_TIMEOUT_MS = 120_000
const MAX_RETRIES = 1
const HEALTH_TIMEOUT_MS = 2_000
const STARTUP_WAIT_MS = 15_000

// --- Ensure .swarm/ exists ---------------------------------------------------

function ensureSwarmDir() {
  mkdirSync(SWARM_STATE_DIR, { recursive: true })
  mkdirSync(PLANS_DIR, { recursive: true })
  mkdirSync(LOG_DIR, { recursive: true })
}

// --- Types -------------------------------------------------------------------

export interface WorkerInfo {
  id: string
  name: string
  port: number
  url: string
}

export interface TaskRecord {
  id: string
  timestamp: string
  worker: string
  task: string
  status: "running" | "success" | "failed" | "timeout"
  sessionId?: string
  resultSummary?: string
  error?: string
  durationMs?: number
  skill?: string
  planId?: string
}

// --- Worker Registry ---------------------------------------------------------

export const WORKERS: WorkerInfo[] = [
  { id: "worker-1", name: "Worker 1", port: 4097, url: "http://127.0.0.1:4097" },
  { id: "worker-2", name: "Worker 2", port: 4098, url: "http://127.0.0.1:4098" },
]

export function getWorker(id: string): WorkerInfo | undefined {
  return WORKERS.find((w) => w.id === id)
}

// --- Task Persistence --------------------------------------------------------

function genTaskId(): string {
  return `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function recordTask(record: TaskRecord) {
  ensureSwarmDir()
  appendFileSync(TASKS_FILE, JSON.stringify(record) + "\n")
}

export function readTaskHistory(limit?: number): TaskRecord[] {
  try {
    const lines = readFileSync(TASKS_FILE, "utf-8").trim().split("\n").filter(Boolean)
    const tasks = lines.map((l) => JSON.parse(l) as TaskRecord)
    return limit ? tasks.slice(-limit) : tasks
  } catch {
    return []
  }
}

// --- Plan Persistence --------------------------------------------------------

export function savePlan(planId: string, content: string) {
  ensureSwarmDir()
  writeFileSync(`${PLANS_DIR}/${planId}.md`, content)
}

export function readPlan(planId: string): string | null {
  try {
    return readFileSync(`${PLANS_DIR}/${planId}.md`, "utf-8")
  } catch {
    return null
  }
}

export function listPlans(): string[] {
  try {
    const { readdirSync } = require("fs")
    return readdirSync(PLANS_DIR)
      .filter((f: string) => f.endsWith(".md"))
      .map((f: string) => f.replace(".md", ""))
  } catch {
    return []
  }
}

// --- PID Management ----------------------------------------------------------

function readPids(): Record<string, number> {
  try {
    return JSON.parse(readFileSync(PID_FILE, "utf-8"))
  } catch {
    return {}
  }
}

function writePids(pids: Record<string, number>) {
  ensureSwarmDir()
  writeFileSync(PID_FILE, JSON.stringify(pids, null, 2))
}

// --- Health Check ------------------------------------------------------------

export async function isWorkerAlive(worker: WorkerInfo): Promise<boolean> {
  try {
    const res = await fetch(`${worker.url}/global/health`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
    return res.ok
  } catch {
    return false
  }
}

// --- Git Worktree ------------------------------------------------------------

function isGitRepo(dir: string): boolean {
  try {
    execSync("git rev-parse --is-inside-work-tree", { cwd: dir, stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

function createWorktree(repoDir: string, workerName: string): string | null {
  try {
    const worktreeBase = `${SWARM_DIR}/.worktrees`
    const worktreePath = `${worktreeBase}/${workerName}`
    mkdirSync(worktreeBase, { recursive: true })

    if (existsSync(worktreePath)) return worktreePath

    const branch = `swarm-${workerName}`
    try {
      execSync(`git worktree add -b ${branch} ${worktreePath} HEAD`, {
        cwd: repoDir,
        stdio: "ignore",
      })
    } catch {
      // Branch might exist, try without -b
      try {
        execSync(`git worktree add ${worktreePath} ${branch}`, {
          cwd: repoDir,
          stdio: "ignore",
        })
      } catch {
        return null
      }
    }
    return worktreePath
  } catch {
    return null
  }
}

// --- Start Worker ------------------------------------------------------------

export async function startWorker(
  worker: WorkerInfo,
  cwd?: string,
  useWorktree?: boolean,
): Promise<{ ok: boolean; msg: string }> {
  if (await isWorkerAlive(worker)) {
    return { ok: true, msg: `${worker.name} already running on port ${worker.port}` }
  }

  // Determine working directory
  let workerDir = cwd || `${WORKER_BASE_DIR}/${worker.id}`

  // Git worktree isolation if requested and possible
  if (useWorktree && isGitRepo(SWARM_DIR)) {
    const wt = createWorktree(SWARM_DIR, worker.id)
    if (wt) workerDir = wt
  }

  mkdirSync(workerDir, { recursive: true })

  const configPath = `${workerDir}/opencode.json`
  if (!existsSync(configPath)) {
    writeFileSync(
      configPath,
      JSON.stringify({ "$schema": "https://opencode.ai/config.json", model: "opencode/big-pickle" })
    )
  }

  mkdirSync(LOG_DIR, { recursive: true })
  const logFile = `${LOG_DIR}/${worker.id}.log`
  const logFd = openSync(logFile, "a")

  const proc = Bun.spawn(
    ["opencode", "serve", "--port", String(worker.port), "--hostname", "127.0.0.1"],
    { cwd: workerDir, stdout: logFd, stderr: logFd, stdin: "ignore" },
  )

  const pids = readPids()
  pids[worker.id] = proc.pid
  writePids(pids)

  const deadline = Date.now() + STARTUP_WAIT_MS
  while (Date.now() < deadline) {
    await sleep(500)
    if (await isWorkerAlive(worker)) {
      return { ok: true, msg: `${worker.name} started on port ${worker.port} (PID ${proc.pid}, dir: ${workerDir})` }
    }
  }

  return { ok: false, msg: `${worker.name} failed to start. Check ${logFile}` }
}

// --- Stop Worker -------------------------------------------------------------

export async function stopWorker(worker: WorkerInfo): Promise<string> {
  const pids = readPids()
  const pid = pids[worker.id]

  if (await isWorkerAlive(worker)) {
    try {
      await fetch(`${worker.url}/instance/dispose`, { method: "POST", signal: AbortSignal.timeout(3000) })
      await sleep(1000)
    } catch {}
  }

  if (pid) {
    try { process.kill(pid) } catch {}
    for (let i = 0; i < 10; i++) {
      await sleep(300)
      try { process.kill(pid, 0) } catch {
        delete pids[worker.id]; writePids(pids)
        return `${worker.name} stopped gracefully (PID ${pid})`
      }
    }
    try { process.kill(pid, 9) } catch {}
    delete pids[worker.id]; writePids(pids)
    return `${worker.name} force-killed (PID ${pid})`
  }

  return `${worker.name} is not running`
}

// --- Ensure Worker -----------------------------------------------------------

export async function ensureWorker(worker: WorkerInfo, cwd?: string): Promise<{ ok: boolean; msg: string }> {
  if (await isWorkerAlive(worker)) return { ok: true, msg: `${worker.name} already online` }
  return startWorker(worker, cwd)
}

// --- Send Task (with persistence) --------------------------------------------

export async function sendToWorker(
  worker: WorkerInfo,
  task: string,
  sessionId?: string,
  timeoutMs: number = DEFAULT_TASK_TIMEOUT_MS,
  skill?: string,
  planId?: string,
): Promise<{ sessionId: string; result: string; taskId: string }> {
  const ready = await ensureWorker(worker)
  if (!ready.ok) throw new Error(ready.msg)

  const taskId = genTaskId()
  const startTime = Date.now()

  // Record task as running
  recordTask({
    id: taskId, timestamp: new Date().toISOString(), worker: worker.id,
    task: task.slice(0, 200), status: "running", skill, planId,
  })

  let lastError: Error | null = null
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const result = await _doSend(worker, task, sessionId, timeoutMs)

      // Record success
      recordTask({
        id: taskId, timestamp: new Date().toISOString(), worker: worker.id,
        task: task.slice(0, 200), status: "success", sessionId: result.sessionId,
        resultSummary: result.result.slice(0, 300),
        durationMs: Date.now() - startTime, skill, planId,
      })

      return { ...result, taskId }
    } catch (err) {
      lastError = err as Error
      if (attempt < MAX_RETRIES) {
        if (!(await isWorkerAlive(worker))) await startWorker(worker)
        sessionId = undefined
      }
    }
  }

  // Record failure
  const status = lastError?.message?.includes("timeout") ? "timeout" as const : "failed" as const
  recordTask({
    id: taskId, timestamp: new Date().toISOString(), worker: worker.id,
    task: task.slice(0, 200), status, error: lastError?.message?.slice(0, 200),
    durationMs: Date.now() - startTime, skill, planId,
  })

  throw lastError!
}

// --- Internal send -----------------------------------------------------------

async function _doSend(
  worker: WorkerInfo, task: string, sessionId: string | undefined, timeoutMs: number,
): Promise<{ sessionId: string; result: string }> {
  if (!sessionId) {
    const res = await fetch(`${worker.url}/session`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: `Task: ${task.slice(0, 60)}` }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`Session create failed: ${res.status} ${await res.text()}`)
    sessionId = (await res.json()).id
  }

  const res = await fetch(`${worker.url}/session/${sessionId}/message`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, parts: [{ type: "text", text: task }] }),
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!res.ok) throw new Error(`Prompt failed: ${res.status} ${await res.text()}`)
  const message = await res.json()

  const textParts = (message.parts || [])
    .filter((p: any) => p.type === "text")
    .map((p: any) => p.text || p.content || "")
    .join("\n")

  return { sessionId: sessionId!, result: textParts || JSON.stringify(message) }
}

// --- Diagnostics -------------------------------------------------------------

export async function runDiagnostics(): Promise<string[]> {
  const checks: string[] = ["=== Swarm Doctor ===", ""]

  // 1. OpenCode binary
  try {
    const ver = execSync("opencode --version", { encoding: "utf-8" }).trim()
    checks.push(`[OK] opencode installed: v${ver}`)
  } catch {
    checks.push("[FAIL] opencode not found in PATH")
  }

  // 2. .swarm/ directory
  checks.push(existsSync(SWARM_STATE_DIR) ? "[OK] .swarm/ directory exists" : "[WARN] .swarm/ not created yet (auto-created on first task)")

  // 3. Workers
  for (const w of WORKERS) {
    const alive = await isWorkerAlive(w)
    checks.push(`${alive ? "[OK]" : "[OFF]"} ${w.name} (port ${w.port})`)
  }

  // 4. Model availability
  try {
    const res = await fetch(`http://127.0.0.1:4097/config/providers`, { signal: AbortSignal.timeout(3000) })
    if (res.ok) {
      const data = await res.json()
      const models = Object.keys(data.providers?.[0]?.models || {})
      const hasBigPickle = models.includes("big-pickle")
      checks.push(hasBigPickle ? "[OK] big-pickle model available" : "[WARN] big-pickle model not found")
    }
  } catch {
    checks.push("[SKIP] Model check (no worker online)")
  }

  // 5. Task history
  const tasks = readTaskHistory()
  const success = tasks.filter((t) => t.status === "success").length
  const failed = tasks.filter((t) => t.status === "failed" || t.status === "timeout").length
  checks.push(`[INFO] Task history: ${tasks.length} total, ${success} success, ${failed} failed`)

  // 6. Plans
  const plans = listPlans()
  checks.push(`[INFO] Plans: ${plans.length} saved`)

  // 7. Git repo
  checks.push(isGitRepo(SWARM_DIR) ? "[OK] Git repo detected (worktree isolation available)" : "[INFO] Not a git repo (worktree isolation disabled)")

  // 8. Disk space
  try {
    const df = execSync(`df -h ${SWARM_DIR} | tail -1`, { encoding: "utf-8" }).trim()
    const parts = df.split(/\s+/)
    checks.push(`[INFO] Disk: ${parts[3]} available (${parts[4]} used)`)
  } catch {}

  return checks
}

// --- Helpers -----------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
