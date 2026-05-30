import { tool } from "@opencode-ai/plugin"
import { WORKERS, getWorker, sendToWorker } from "./_shared"

const SKILL_PROMPTS: Record<string, { description: string; prompt: string }> = {
  "code-review": {
    description: "Dispatch a code review task to a worker",
    prompt: `You are a senior code reviewer. Analyze the code thoroughly and report:
1. **Bugs & Logic Errors**: Potential bugs, off-by-one errors, null references
2. **Security Issues**: Injection, auth flaws, data exposure
3. **Performance**: Inefficiencies, N+1 queries, memory leaks
4. **Maintainability**: Naming, structure, duplication, complexity
5. **Suggestions**: Concrete improvements with code examples

Be specific with file paths and line numbers. Prioritize issues by severity.`,
  },
  "security": {
    description: "Dispatch a security audit task to a worker",
    prompt: `You are a security auditor. Perform a thorough security review:
1. **Input Validation**: SQL injection, XSS, command injection, path traversal
2. **Authentication & Authorization**: Auth bypass, privilege escalation, session management
3. **Data Exposure**: Sensitive data in logs, hardcoded secrets, PII handling
4. **Dependencies**: Known CVEs, outdated packages
5. **Configuration**: Insecure defaults, missing headers, CORS

Rate each finding: CRITICAL / HIGH / MEDIUM / LOW. Provide remediation steps.`,
  },
  "analyze": {
    description: "Dispatch a codebase analysis task to a worker",
    prompt: `You are a code analyst. Analyze the codebase and provide:
1. **Architecture Overview**: Project structure, patterns used, tech stack
2. **Entry Points**: Main files, API routes, CLI commands
3. **Key Components**: Core modules, their responsibilities, and how they interact
4. **Data Flow**: How data moves through the system
5. **Dependencies**: Key external dependencies and their roles
6. **Technical Debt**: Areas that need refactoring

Present findings in a clear, structured format.`,
  },
  "build-fix": {
    description: "Dispatch a build/test fix task to a worker",
    prompt: `You are a build engineer. Your job is to:
1. **Identify the error**: Parse build output, test failures, or lint errors
2. **Root cause**: Trace the error to its source
3. **Fix**: Apply the minimal correct fix
4. **Verify**: Run the build/test again to confirm the fix works
5. **Prevent**: Suggest how to prevent similar issues

Focus on fixing the immediate problem first, then suggest preventive measures.`,
  },
  "tdd": {
    description: "Dispatch a test-driven development task to a worker",
    prompt: `You are a TDD practitioner. Follow the Red-Green-Refactor cycle:
1. **Red**: Write failing tests first that define the expected behavior
2. **Green**: Write the minimal code to make tests pass
3. **Refactor**: Clean up while keeping tests green

For each step, show the test code, the implementation, and the test result.
Write comprehensive tests covering edge cases, error handling, and boundary conditions.`,
  },
}

/**
 * skills_run - Run a predefined skill on a worker
 */
export default tool({
  description:
    "Run a predefined skill (code-review, security, analyze, build-fix, tdd) on a worker. " +
    "Each skill adds a specialized system prompt to guide the worker's behavior. " +
    "The worker auto-starts if needed.",
  args: {
    skill: tool.schema
      .enum(["code-review", "security", "analyze", "build-fix", "tdd"])
      .describe("Which skill to use"),
    target: tool.schema
      .string()
      .describe("What to apply the skill to (e.g. file path, directory, description of what to review)"),
    worker: tool.schema
      .enum(["worker-1", "worker-2"])
      .optional()
      .describe("Worker to use (default: worker-1)"),
  },
  async execute(args) {
    const worker = getWorker(args.worker || "worker-1")!
    const skill = SKILL_PROMPTS[args.skill]
    if (!skill) return `Unknown skill: ${args.skill}`

    const fullPrompt = `${skill.prompt}\n\n## Target:\n${args.target}`

    try {
      const { result, taskId } = await sendToWorker(worker, fullPrompt, undefined, undefined, args.skill)

      return [
        `=== Skill: ${args.skill} | ${worker.name} ===`,
        `Task ID: ${taskId}`,
        `---`,
        result,
      ].join("\n")
    } catch (err) {
      return `Error running skill ${args.skill}: ${(err as Error).message}`
    }
  },
})

/** List available skills */
export const list = tool({
  description: "List all available skills with descriptions.",
  args: {},
  async execute() {
    const lines = ["=== Available Skills ===", ""]
    for (const [name, info] of Object.entries(SKILL_PROMPTS)) {
      lines.push(`  ${name.padEnd(15)} - ${info.description}`)
    }
    lines.push("", "Usage: skills(skill: \"code-review\", target: \"src/auth/\", worker: \"worker-1\")")
    return lines.join("\n")
  },
})
