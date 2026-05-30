import { tool } from "@opencode-ai/plugin"
import { WORKERS, getWorker, sendToWorker, ensureWorker } from "./_shared"

/** Send same task to ALL workers */
export const all = tool({
  description: "Send the SAME task to ALL workers in parallel. Results recorded to .swarm/tasks.jsonl.",
  args: {
    task: tool.schema.string().describe("Task to broadcast"),
  },
  async execute(args) {
    await Promise.all(WORKERS.map((w) => ensureWorker(w)))
    const results = await Promise.allSettled(
      WORKERS.map(async (w) => {
        const { result, taskId } = await sendToWorker(w, args.task)
        return { id: w.id, name: w.name, result, taskId }
      }),
    )
    const out: string[] = [`=== Broadcast (${WORKERS.length} workers) ===`, ""]
    for (const r of results) {
      if (r.status === "fulfilled") {
        out.push(`--- ${r.value.name} [${r.value.taskId}] ---`, r.value.result, "")
      } else {
        out.push(`--- FAILED ---`, `${r.reason}`, "")
      }
    }
    return out.join("\n")
  },
})

/** Send DIFFERENT tasks to different workers */
export const split = tool({
  description:
    'Send different tasks to different workers in parallel. ' +
    'Input: JSON array [{"worker":"worker-1","task":"..."},{"worker":"worker-2","task":"..."}]',
  args: {
    assignments: tool.schema.string().describe('JSON array of {worker, task} objects'),
  },
  async execute(args) {
    let parsed: { worker: string; task: string }[]
    try {
      parsed = JSON.parse(args.assignments)
      if (!Array.isArray(parsed)) throw new Error("not array")
    } catch (e) {
      return `Invalid JSON. Expected [{"worker":"worker-1","task":"..."}]. ${e}`
    }
    for (const a of parsed) {
      if (!getWorker(a.worker)) return `Unknown worker: ${a.worker}`
    }

    const results = await Promise.allSettled(
      parsed.map(async (a) => {
        const w = getWorker(a.worker)!
        const { result, taskId } = await sendToWorker(w, a.task)
        return { worker: a.worker, name: w.name, task: a.task, result, taskId }
      }),
    )

    const out: string[] = [`=== Split (${parsed.length} tasks) ===`, ""]
    for (const r of results) {
      if (r.status === "fulfilled") {
        out.push(`--- ${r.value.name} [${r.value.taskId}] ---`)
        out.push(`Task: ${r.value.task}`, `Result:`, r.value.result, "")
      } else {
        out.push(`--- FAILED ---`, `${r.reason}`, "")
      }
    }
    return out.join("\n")
  },
})
