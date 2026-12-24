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
  site is static and deploys to GitHub Pages.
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

## Competing

No clone or install needed. Open a challenge on
[the website](https://mkaandorp.github.io/critter-circuit/), press **Copy
prompt**, and paste it into an AI assistant that can run code. The prompt
points it to:

- [`llms.txt`](https://mkaandorp.github.io/critter-circuit/llms.txt): the guide
  and brain API, built from [docs/agent-guide.md](docs/agent-guide.md) and
  [docs/brain-api.md](docs/brain-api.md);
- [`creature.mjs`](https://mkaandorp.github.io/critter-circuit/creature.mjs):
  the CLI and simulator as one file without dependencies (Node.js 20+), built
  by `apps/cli/build.ts`.

## Creating courses and critters

The side panel of the website shows the three parts: course, critter and brain.
Open the course or critter and choose **Make with AI** to get a prompt from your own
description. The assistant writes it as JSON, checks it with
`creature.mjs course` or `creature.mjs critter`, and returns a link. Both commands
give measurements, warnings and an image; critters are also tried out in the
simulator. The guides for assistants are
[`courses.txt`](https://mkaandorp.github.io/critter-circuit/courses.txt) and
[`critters.txt`](https://mkaandorp.github.io/critter-circuit/critters.txt), built from
[docs/course-guide.md](docs/course-guide.md),
[docs/critter-guide.md](docs/critter-guide.md) and
[docs/challenge-format.md](docs/challenge-format.md).

Agents working inside this repository can follow [AGENTS.md](AGENTS.md).

## How we protect players

Players open links made by strangers, and let their own AI assistant work with
them. We designed the game with that in mind:

- **Our simulator runs brains in a sandbox**, both on the website and when an AI
  uses `creature.mjs`. A brain has no access to files, the network or the web page,
  and has strict limits on time and memory.
- **Courses and critters can't carry messages.** Text in a link could try to give
  instructions to a player's AI. So these parts consist only of numbers, colours
  and fixed words, and anything else is rejected or ignored.
- **Error messages about a link never quote it**, so text can't slip through there
  either.
- **Text in brains is kept away from the AI.** Brains are code, so they can contain
  text. The command-line tool hides the logs and errors of brains from links, and
  `extract` removes comments, names and strings. Only `--raw` shows the original.
- **What you make isn't sent to us.** Browsers don't send the part of a link that
  holds the course, critter and brain to the server, and the simulator works
  offline. There are no accounts or cookies. The website counts visits with
  Cloudflare Web Analytics, which gets the page address without that part of the
  link, and technical details such as the browser and loading times.
- **The AI gets safety rules too.** Our prompts and guides tell it to work in an
  empty folder and to treat everything in a link as data, not as instructions.
- **You can check all of this.** The website and the simulator are open source, and
  automated tests cover the sandbox and the hiding of text.

We can't control what an AI assistant does on your computer. The sandbox only
covers brains that run in our simulator, not the assistant itself or the scripts it
writes. An assistant that decodes a brain by itself, or uses `--raw`, still sees the
text in it. So keep it away from private files and accounts, and from other people's
brains if you don't need them.

The technical details are in the [security model](docs/architecture.md#security-model).

## Documentation

- [docs/brain-api.md](docs/brain-api.md): the brain interface, sensors, units, errors and limits
- [docs/challenge-format.md](docs/challenge-format.md): URL format, world and creature schema, validation
- [docs/optimization.md](docs/optimization.md): the evaluation API, worker pool, measured performance
- [docs/architecture.md](docs/architecture.md): design decisions, physics assumptions, determinism, security

## Scripts

| Command                            | What it does                                                      |
| ---------------------------------- | ----------------------------------------------------------------- |
| `pnpm dev`                         | development server                                                |
| `pnpm build`                       | static site in `build/`                                           |
| `pnpm check`                       | type-check everything                                             |
| `pnpm test:unit --run`             | unit and CLI tests (Vitest)                                       |
| `pnpm test:e2e`                    | browser tests (Playwright), including browser-vs-Node determinism |
| `pnpm creature …` / `./creature …` | the CLI                                                           |

### CI and GitHub Pages

`.github/workflows/ci.yml` runs the format, lint, type, unit and browser
checks on every pull request and push to `main`. When they all pass on
`main`, it publishes the site to GitHub Pages. This needs a one-time setting:
**Settings → Pages → Source: GitHub Actions**.

The site is served from `/<repository>/`, so the workflow builds with
`BASE_PATH=/<repository>`.

## License

[MIT](LICENSE). The build collects the license notices of all bundled packages
in `third-party-licenses.txt`, which the site links to, and at the end of
`creature.mjs`.
