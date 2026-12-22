<script lang="ts">
	import { agentPrompt } from '../agent-prompt.ts';

	let { challengeUrl }: { challengeUrl: string } = $props();
	const prompt = $derived(challengeUrl ? agentPrompt(challengeUrl) : '');
</script>

<h3>Let your AI solve it</h3>
<p>
	Give this prompt to an assistant that can run code, such as Claude Code or Codex. There is nothing
	to install: it downloads the simulator as one file and returns a solution link.
</p>
<pre data-testid="agent-prompt">{prompt}</pre>

<h3>Command line</h3>
<pre>node creature.mjs inspect "&lt;url&gt;"
node creature.mjs evaluate "&lt;url&gt;" brain.js --json
node creature.mjs evaluate "&lt;url&gt;" brain.js --telemetry
node creature.mjs optimize "&lt;url&gt;" brain.js --seconds 30
node creature.mjs share "&lt;url&gt;" brain.js</pre>
<p>
	It runs exactly the same physics and sandbox as this page, so scores match. Search scripts can
	import <code>createEvaluatorPool</code> from <code>creature.mjs</code> to test dozens of brains per
	second.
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
