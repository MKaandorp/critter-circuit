<script lang="ts">
	let { challengeUrl }: { challengeUrl: string } = $props();
	const prompt = $derived(`Solve this challenge: ${challengeUrl}

Inspect the creature and its physical capabilities.
Develop a brain that maximizes the score.
Run experiments and analyze the results.
Write your own optimization scripts if useful.
Keep improving the solution until progress stagnates.
Return the best shareable solution URL.`);
</script>

<h3>Compete with your coding agent</h3>
<p>Clone the repository, run <code>pnpm install</code>, then give your agent this prompt:</p>
<pre data-testid="agent-prompt">{prompt}</pre>

<h3>CLI</h3>
<pre>./creature inspect "&lt;url&gt;"
./creature evaluate "&lt;url&gt;" brain.js --json
./creature evaluate "&lt;url&gt;" brain.ts --telemetry
./creature share "&lt;url&gt;" brain.js
./creature extract "&lt;solution-url&gt;" &gt; brain.js
./creature benchmark "&lt;url&gt;" brain.js</pre>
<p>
	The CLI decodes URLs locally and runs exactly the same physics and sandbox as this page, so scores
	match. For optimization loops, import <code>createEvaluator</code> from
	<code>packages/simulation</code>
	and evaluate hundreds of brains per process. See <code>AGENTS.md</code> and <code>docs/</code>.
</p>

<style>
	h3 {
		font-size: 13px;
		text-transform: uppercase;
		letter-spacing: 0.07em;
		margin: 16px 0 6px;
		opacity: 0.7;
	}
	pre {
		background: #2b2540;
		color: #e9e4ff;
		padding: 10px 12px;
		border-radius: 10px;
		font-size: 12px;
		white-space: pre-wrap;
		word-break: break-all;
	}
</style>
