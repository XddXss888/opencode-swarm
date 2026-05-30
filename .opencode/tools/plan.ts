import { tool } from "@opencode-ai/plugin"
import { WORKERS, getWorker, sendToWorker, savePlan, readPlan, listPlans } from "./_shared"

/**
 * plan - Create an execution plan before dispatching.
 * Uses a worker to analyze the task and produce a structured plan,
 * saved to .swarm/plans/ for reference.
 */
export default tool({
  description:
    "Create an execution plan before dispatching tasks to workers. " +
    "Sends the task to a worker for analysis, saves the plan to .swarm/plans/, " +
    "and returns the plan for your review. Use this before complex multi-step tasks. " +
    "Workflow: plan -> review -> dispatch/broadcast_split.",
  args: {
    task: tool.schema.string().describe("The task or goal to plan for"),
    worker: tool.schema.enum(["worker-1", "worker-2"]).optional()
      .describe("Which worker to use for planning (default: worker-1)"),
  },
  async execute(args) {
    const worker = getWorker(args.worker || "worker-1")!
    const planId = `plan_${Date.now()}`

    const planPrompt = [
      "You are a planning assistant. Analyze the following task and create a structured execution plan.",
      "Output a markdown plan with:",
      "1. **Goal**: What needs to be achieved",
      "2. **Sub-tasks**: Break into independent sub-tasks that can be parallelized",
      "3. **Dependencies**: Which sub-tasks depend on others",
      "4. **Worker assignment**: Suggest which worker handles which sub-task",
      "5. **Verification**: How to verify each sub-task is complete",
      "",
      "Available workers: worker-1, worker-2",
      "",
      `## Task to plan:\n${args.task}`,
    ].join("\n")

    try {
      const { result, taskId } = await sendToWorker(worker, planPrompt, undefined, undefined, "plan", planId)

      // Save plan to .swarm/plans/
      const planContent = `# Plan: ${args.task.slice(0, 80)}\n\nCreated: ${new Date().toISOString()}\nPlanner: ${worker.id}\nID: ${planId}\n\n---\n\n${result}`
      savePlan(planId, planContent)

      return [
        `=== Execution Plan (${planId}) ===`,
        `Saved to: .swarm/plans/${planId}.md`,
        `---`,
        result,
        `---`,
        `To execute this plan, use dispatch or broadcast_split with the sub-tasks above.`,
      ].join("\n")
    } catch (err) {
      return `Error creating plan: ${(err as Error).message}`
    }
  },
})

/** List saved plans */
export const list = tool({
  description: "List all saved execution plans in .swarm/plans/.",
  args: {},
  async execute() {
    const plans = listPlans()
    if (plans.length === 0) return "No plans saved yet. Use the plan tool to create one."
    return ["=== Saved Plans ===", "", ...plans.map((p) => `  - ${p}`)].join("\n")
  },
})

/** Read a saved plan */
export const read = tool({
  description: "Read a specific saved plan by ID.",
  args: {
    planId: tool.schema.string().describe("Plan ID to read"),
  },
  async execute(args) {
    const content = readPlan(args.planId)
    if (!content) return `Plan "${args.planId}" not found. Use plan_list to see available plans.`
    return content
  },
})
