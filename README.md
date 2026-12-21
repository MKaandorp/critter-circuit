# Critter Circuit

A browser-based 3D creature locomotion competition, built to show off short,
automated feedback loops in AI-assisted engineering.

Participants point their AI coding agents at a challenge URL. The agent
inspects the creature, writes a JavaScript **brain**, runs headless physics
simulations, analyses the results, improves the brain, and finally returns a
**solution URL** that contains everything: world, creature and brain. Anyone
can open that URL to watch the run, or try to beat it.

- Real 3D rigid-body physics (Rapier, deterministic WebAssembly build):
  creatures move only through motor torques at their joints.
- Brains run in a QuickJS WebAssembly sandbox, identically in the browser and
  the CLI. Browser and Node.js scores are bit-identical (tested).
- No backend: the whole challenge and solution live in the URL fragment. The
  site is static and deploys to Cloudflare Pages.
- A 10-second simulation evaluates in ~60–80 ms on a laptop core.

## Quick start

```sh
pnpm install
pnpm dev                      # website at http://localhost:5173
./creature challenges         # built-in challenge URLs
./creature inspect "<url>"
./creature evaluate "<url>" examples/brains/periodic.js
./creature share "<url>" examples/brains/periodic.js
```

To compete, give your coding agent this prompt from inside the repository:

```
Solve this challenge: <URL>

Inspect the creature and its physical capabilities.
Develop a brain that maximizes the score.
Run experiments and analyze the results.
Write your own optimization scripts if useful.
Keep improving the solution until progress stagnates.
Return the best shareable solution URL.
```

[AGENTS.md](AGENTS.md) tells the agent everything else.

## Documentation

- [docs/brain-api.md](docs/brain-api.md): the brain interface, sensors, units, errors and limits
- [docs/challenge-format.md](docs/challenge-format.md): URL format, world and creature schema, validation
- [docs/optimization.md](docs/optimization.md): the evaluation API, worker pool, measured performance
- [docs/architecture.md](docs/architecture.md): design decisions, physics assumptions, determinism, security

## Scripts

| Command                            | What it does                                                        |
| ---------------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                         | development server                                                  |
| `pnpm build`                       | static site in `build/` (deploy this directory to Cloudflare Pages) |
| `pnpm check`                       | type-check everything                                               |
| `pnpm test:unit --run`             | unit and CLI tests (Vitest)                                         |
| `pnpm test:e2e`                    | browser tests (Playwright), including browser-vs-Node determinism   |
| `pnpm creature …` / `./creature …` | the CLI                                                             |

### Deploying to Cloudflare Pages

Build command `pnpm build`, output directory `build`. No environment
variables, functions or bindings are needed.
