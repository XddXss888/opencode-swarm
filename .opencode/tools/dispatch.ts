import { tool } from "@opencode-ai/plugin"
import { WORKERS, getWorker, sendToWorker } from "./_shared"

export default tool({
  description:
    "Send a task to a specific worker. Auto-starts if needed, auto-retries on failure, " +
    "records to .swarm/tasks.jsonl. Each worker is an independent OpenCode AI agent.",
  args: {
    worker: tool.schema.enum(["worker-1", "worker-2"]).describe("Target worker"),
    task: tool.schema.string().describe("Task description (be specific)"),
    sessionId: tool.schema.string().optional().describe("Existing session ID for follow-up"),
    timeout: tool.schema.number().optional().describe("Timeout in seconds (default 120)"),
  },
  async execute(args) {
    const worker = getWorker(args.worker)
    if (!worker) return `Unknown worker: ${args.worker}`

    try {
      const { sessionId, result, taskId } = await sendToWorker(
        worker, args.task, args.sessionId, (args.timeout || 120) * 1000,
      )
      return [
        `=== ${worker.name} Result ===`,
        `Task ID: ${taskId} | Session: ${sessionId}`,
        `---`,
        result,
      ].join("\n")
    } catch (err) {
      const msg = (err as Error).message
      return msg.includes("timeout")
        ? `${worker.name} timed out after ${args.timeout || 120}s.`
        : `Error: ${msg}`
    }
  },
})
