import { tool } from "@opencode-ai/plugin"
import { WORKERS, getWorker, startWorker, stopWorker, isWorkerAlive, readTaskHistory, runDiagnostics } from "./_shared"

/** Start workers */
export const start = tool({
  description:
    "Start worker OpenCode instances. Optionally specify a working directory (cwd) " +
    "or use git worktree isolation (useWorktree).",
  args: {
    worker: tool.schema.enum(["worker-1", "worker-2", "all"]).describe('Worker ID or "all"'),
    cwd: tool.schema.string().optional().describe("Working directory for the worker(s)"),
    useWorktree: tool.schema.boolean().optional().describe("Use git worktree for isolation (requires git repo)"),
  },
  async execute(args) {
    const targets = args.worker === "all" ? WORKERS : [getWorker(args.worker)!]
    const results: string[] = []
    for (const w of targets) {
      const r = await startWorker(w, args.cwd, args.useWorktree)
      results.push(`${r.ok ? "[OK]" : "[FAIL]"} ${r.msg}`)
    }
    return results.join("\n")
  },
})

/** Stop workers gracefully */
export const stop = tool({
  description: "Stop worker OpenCode instances gracefully (dispose API -> SIGTERM -> SIGKILL).",
  args: {
    worker: tool.schema.enum(["worker-1", "worker-2", "all"]).describe('Worker ID or "all"'),
  },
  async execute(args) {
    const targets = args.worker === "all" ? WORKERS : [getWorker(args.worker)!]
    const results: string[] = []
    for (const w of targets) results.push(await stopWorker(w))
    return results.join("\n")
  },
})

/** Check worker status */
export const status = tool({
  description: "Check which workers are online.",
  args: {},
  async execute() {
    const lines: string[] = ["=== Worker Status ===", ""]
    for (const w of WORKERS) {
      lines.push(`${(await isWorkerAlive(w)) ? "[ONLINE] " : "[OFFLINE]"} ${w.name} (${w.id}) - port ${w.port}`)
    }
    const online = (await Promise.all(WORKERS.map(isWorkerAlive))).filter(Boolean).length
    lines.push("", `Total: ${online}/${WORKERS.length} online`)
    return lines.join("\n")
  },
})

/** Read worker logs */
export const logs = tool({
  description: "Read a worker's log file for debugging.",
  args: {
    worker: tool.schema.enum(["worker-1", "worker-2"]).describe("Worker ID"),
    lines: tool.schema.number().optional().describe("Lines to show (default 50)"),
  },
  async execute(args) {
    try {
      const content = require("fs").readFileSync(`/mnt/workspace/opencode-swarm/logs/${args.worker}.log`, "utf-8")
      const all = content.split("\n")
      return `=== ${args.worker} logs (last ${args.lines || 50} lines) ===\n${all.slice(-(args.lines || 50)).join("\n")}`
    } catch { return `No logs found for ${args.worker}.` }
  },
})

/** Task history */
export const history = tool({
  description: "Show dispatched task history from .swarm/tasks.jsonl. Includes status, worker, duration, and result summary.",
  args: {
    limit: tool.schema.number().optional().describe("Number of recent tasks to show (default 20)"),
    status: tool.schema.enum(["all", "success", "failed", "timeout"]).optional().describe("Filter by status"),
  },
  async execute(args) {
    let tasks = readTaskHistory(args.limit || 20)
    if (args.status && args.status !== "all") {
      tasks = tasks.filter((t) => t.status === args.status)
    }
    if (tasks.length === 0) return "No task history yet."

    const lines: string[] = ["=== Task History ===", ""]
    for (const t of tasks) {
      const dur = t.durationMs ? `${(t.durationMs / 1000).toFixed(1)}s` : "-"
      const skill = t.skill ? ` [${t.skill}]` : ""
      const icon = t.status === "success" ? "OK" : t.status === "running" ? ".." : "!!"
      lines.push(`[${icon}] ${t.timestamp.slice(0, 19)} | ${t.worker} | ${dur}${skill}`)
      lines.push(`    Task: ${t.task}`)
      if (t.resultSummary) lines.push(`    Result: ${t.resultSummary.slice(0, 120)}...`)
      if (t.error) lines.push(`    Error: ${t.error}`)
      lines.push("")
    }
    return lines.join("\n")
  },
})

/** Doctor diagnostics */
export const doctor = tool({
  description: "Run diagnostics to check if the swarm environment is healthy. Checks opencode binary, workers, model, disk, task history.",
  args: {},
  async execute() {
    const checks = await runDiagnostics()
    return checks.join("\n")
  },
})
