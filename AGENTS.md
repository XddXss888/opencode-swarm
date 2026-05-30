# OpenCode Swarm

## Architecture

Master-Worker pattern with OpenCode instances. You are the Master orchestrator.

## Workflow: Plan -> Execute -> Verify

1. **Plan** (optional): `plan(task)` - Create a structured execution plan, saved to `.swarm/plans/`
2. **Execute**: `dispatch` / `broadcast_split` / `broadcast_all` / `skills` - Send tasks to workers
3. **Review**: `workers_history` - Check task results and history

## Tools

### Lifecycle
| Tool | Usage |
|------|-------|
| `workers_start(worker, cwd?, useWorktree?)` | Start workers (optional git worktree isolation) |
| `workers_stop(worker)` | Graceful shutdown |
| `workers_status()` | Check online status |
| `workers_doctor()` | Full diagnostics |
| `workers_logs(worker)` | Read worker logs |
| `workers_history(limit?, status?)` | Task history from .swarm/tasks.jsonl |

### Planning
| Tool | Usage |
|------|-------|
| `plan(task, worker?)` | Create execution plan |
| `plan_list()` | List saved plans |
| `plan_read(planId)` | Read a plan |

### Dispatch
| Tool | Usage |
|------|-------|
| `dispatch(worker, task)` | Single task to one worker |
| `broadcast_split(assignments)` | Different tasks to different workers in parallel |
| `broadcast_all(task)` | Same task to all workers |

### Skills (specialized prompts)
| Tool | Usage |
|------|-------|
| `skills(skill, target, worker?)` | Run a skill: code-review, security, analyze, build-fix, tdd |
| `skills_list()` | List available skills |

## Persistence (.swarm/)

```
.swarm/
├── tasks.jsonl    # All task records (append-only)
├── plans/         # Saved execution plans
└── pids.json      # Worker process IDs
```

## Tips

- Workers auto-start on dispatch, no need to manually start
- Use `plan` first for complex multi-step work
- Use `skills` for specialized tasks instead of raw dispatch
- Check `workers_history` to see what was done
- Run `workers_doctor` to diagnose problems
- All results persist across Master restarts
