# OpenCode Swarm

Master-Worker multi-agent orchestration framework built on [OpenCode](https://opencode.ai).

One Master OpenCode instance manages multiple Worker OpenCode instances. The Master breaks down complex tasks, dispatches them to Workers in parallel, collects results, and presents a unified answer.

Inspired by [oh-my-codex](https://github.com/Yeachan-Heo/oh-my-codex)'s team architecture.

## Architecture

```
                      User
                        |
                        v
                +--------------+
                |    Master    |  opencode TUI
                |   (port ?)   |  18 custom tools
                +------+-------+
                       |
          +------------+------------+
          |                         |
   +------v------+          +------v------+
   |  Worker 1   |          |  Worker 2   |
   | (port 4097) |          | (port 4098) |
   |  serve mode |          |  serve mode |
   +-------------+          +-------------+
```

- **Master**: The OpenCode instance you interact with. Has custom tools for dispatching, planning, skills, diagnostics.
- **Workers**: Headless OpenCode servers (`opencode serve`) that receive tasks via HTTP API, execute them independently, and return results.
- **Workers auto-start**: No manual setup needed. Workers are spawned automatically when you dispatch tasks.
- **Persistence**: All task history is recorded to `.swarm/tasks.jsonl`. Plans are saved to `.swarm/plans/`.

## Features

| Feature | Description |
|---------|-------------|
| **Auto Worker Management** | Workers start/stop automatically via tools |
| **Task Dispatch** | Single or parallel task distribution |
| **Plan-Execute Workflow** | Create plans before executing complex tasks |
| **5 Skill Presets** | code-review, security, analyze, build-fix, tdd |
| **Task Persistence** | All tasks recorded to `.swarm/tasks.jsonl` |
| **Auto Retry** | Failed tasks retry once automatically |
| **Timeout Protection** | 2-minute default timeout per task |
| **Graceful Shutdown** | Dispose API -> SIGTERM -> SIGKILL |
| **Worker Logs** | stdout/stderr saved to `logs/` |
| **Doctor Diagnostics** | 8-item environment health check |
| **Git Worktree Isolation** | Optional per-worker git worktree |

## Requirements

- [OpenCode](https://opencode.ai) v1.10+
- [Bun](https://bun.sh) runtime (used by OpenCode for custom tools)
- An LLM provider configured in OpenCode (or use the free `opencode/big-pickle` model)

## Installation

### Quick Start

```bash
# 1. Install OpenCode (if not installed)
curl -fsSL https://opencode.ai/install | bash

# 2. Clone this repo
git clone https://github.com/XddXss888/opencode-swarm.git
cd opencode-swarm

# 3. Install dependencies (auto-runs on first opencode launch)
cd .opencode && bun install && cd ..

# 4. Launch
opencode
```

### Cloud / Container Deployment

```bash
# Clone into your persistent workspace
cd /mnt/workspace  # or your persistent directory
git clone https://github.com/XddXss888/opencode-swarm.git
cd opencode-swarm
opencode
```

### Configure Model

By default, this project uses `opencode/big-pickle` (free). To change it:

1. Edit `opencode.json` -> `"model"` field
2. Edit `workers/worker-1/opencode.json` and `workers/worker-2/opencode.json`
3. Edit `.opencode/tools/_shared.ts` -> `MODEL` constant

## Usage

Start the Master and talk to it naturally:

```bash
cd opencode-swarm
opencode
```

### Basic Commands

```
# Check environment
运行 doctor 检查环境

# Simple task dispatch
让 worker-1 查看系统磁盘使用情况

# Parallel dispatch
worker-1 分析前端代码，worker-2 分析后端代码，汇总给我

# Plan before execute
帮我规划一下如何重构认证模块

# Use a skill
用 code-review 技能审查 src/auth.ts

# View task history
查看最近的任务历史

# Shutdown workers
关闭所有 worker
```

### Workflow: Plan -> Execute -> Review

For complex tasks, follow the staged workflow:

```
1. Plan:    "帮我规划一下这个任务"        -> plan tool -> .swarm/plans/
2. Execute: "按照计划执行"              -> dispatch / broadcast_split
3. Review:  "查看任务历史"              -> workers_history
```

## Tools Reference

### Worker Lifecycle

| Tool | Description |
|------|-------------|
| `workers_start(worker, cwd?, useWorktree?)` | Start workers |
| `workers_stop(worker)` | Graceful shutdown |
| `workers_status()` | Online status |
| `workers_logs(worker, lines?)` | Worker logs |
| `workers_history(limit?, status?)` | Task history |
| `workers_doctor()` | 8-item diagnostics |

### Task Dispatch

| Tool | Description |
|------|-------------|
| `dispatch(worker, task, sessionId?, timeout?)` | Single task to one worker |
| `broadcast_all(task)` | Same task to all workers |
| `broadcast_split(assignments)` | Different tasks in parallel |

### Planning

| Tool | Description |
|------|-------------|
| `plan(task, worker?)` | Create execution plan |
| `plan_list()` | List saved plans |
| `plan_read(planId)` | Read a plan |

### Skills

| Tool | Description |
|------|-------------|
| `skills(skill, target, worker?)` | Run a skill preset |
| `skills_list()` | List available skills |

Available skills: `code-review`, `security`, `analyze`, `build-fix`, `tdd`

## Project Structure

```
opencode-swarm/
├── opencode.json                    # Master config
├── AGENTS.md                        # AI orchestration guide
├── .gitignore
├── .opencode/
│   ├── package.json                 # SDK dependencies
│   └── tools/
│       ├── _shared.ts               # Core: lifecycle + persistence + diagnostics
│       ├── workers.ts               # start/stop/status/logs/history/doctor
│       ├── dispatch.ts              # Single task dispatch
│       ├── broadcast.ts             # Parallel dispatch (all/split)
│       ├── plan.ts                  # Plan-Execute workflow
│       └── skills.ts               # 5 skill presets
├── .swarm/                          # Runtime state (auto-created, gitignored)
│   ├── tasks.jsonl                  # Task records
│   ├── plans/                       # Execution plans
│   └── pids.json                    # Worker PIDs
├── logs/                            # Worker logs (gitignored)
└── workers/
    ├── worker-1/opencode.json       # Worker 1 config
    └── worker-2/opencode.json       # Worker 2 config
```

## Configuration

### Adding More Workers

Edit `.opencode/tools/_shared.ts`, add entries to `WORKERS` array:

```typescript
export const WORKERS: WorkerInfo[] = [
  { id: "worker-1", name: "Worker 1", port: 4097, url: "http://127.0.0.1:4097" },
  { id: "worker-2", name: "Worker 2", port: 4098, url: "http://127.0.0.1:4098" },
  { id: "worker-3", name: "Worker 3", port: 4099, url: "http://127.0.0.1:4099" },
]
```

Then create `workers/worker-3/opencode.json` with the same config.

### Changing the Model

Edit the `MODEL` constant in `_shared.ts`:

```typescript
const MODEL = { providerID: "anthropic", modelID: "claude-sonnet-4-20250514" }
```

### Task Timeout

Default is 120 seconds. Change `DEFAULT_TASK_TIMEOUT_MS` in `_shared.ts`, or pass `timeout` parameter per-dispatch.

### Adding Custom Skills

Edit `.opencode/tools/skills.ts`, add entries to `SKILL_PROMPTS`:

```typescript
"my-skill": {
  description: "What this skill does",
  prompt: "System prompt for the worker...",
},
```

## How It Works

1. **Master** runs as a normal OpenCode TUI with custom tools in `.opencode/tools/`
2. When you dispatch a task, the tool:
   - Checks if the target Worker is running (health check)
   - Auto-starts the Worker via `opencode serve --port <port>` if needed
   - Creates a session on the Worker via `POST /session`
   - Sends the task via `POST /session/:id/message` with the configured model
   - Waits for the response (with timeout)
   - Records the task to `.swarm/tasks.jsonl`
   - Returns the result to the Master
3. Workers are independent OpenCode instances with full tool access (bash, file read/write, etc.)

## Troubleshooting

```
# Run diagnostics
(in Master) 运行 doctor

# Check worker logs
(in Master) 查看 worker-1 的日志

# Manual worker health check
curl http://127.0.0.1:4097/global/health

# Kill stuck workers
pkill -f "opencode serve"
```

## License

MIT
