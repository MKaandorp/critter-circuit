<script lang="ts">
	import { agentPrompt, coursePrompt, critterPrompt } from '../agent-prompt.ts';
	import type { PartKind } from '../parts.ts';

	let {
		kind,
		challengeUrl,
		seconds,
		wishes = $bindable(),
		oncopy
	}: {
		kind: PartKind;
		challengeUrl: string;
		seconds: number;
		wishes: string;
		oncopy: (prompt: string) => void;
	} = $props();

	const KINDS = {
		course: {
			intro: 'Describe the course you want.',
			ideas: [
				'A narrow temple corridor with stairs, a gap to jump and a low tunnel',
				'An icy downhill slide that ends in rough rocks',
				'An easy course for beginners that gets harder every two metres'
			],
			hint: 'It is made for the critter you have open now. You cannot choose its name.'
		},
		critter: {
			intro: 'Describe the critter you want.',
			ideas: [
				'A long-necked dinosaur with four sturdy legs and a swinging tail',
				'A crab with six legs that walks sideways and has two big claws',
				'A small frog with strong back legs that is built for jumping'
			],
			hint: 'It starts on the course you have open now. You cannot choose its name or main colour.'
		},
		brain: {
			intro: 'Your AI teaches this critter to get as far as it can on this course.',
			ideas: [
				'It should hop like a kangaroo',
				'A calm and elegant walk, without falling over',
				'Surprise me with an unusual way of moving'
			],
			hint: 'You get back a link with the brain in it, and its score.'
		}
	};
	const current = $derived(KINDS[kind]);
	const prompt = $derived.by(() => {
		if (!challengeUrl) return '';
		if (kind === 'course') return coursePrompt(challengeUrl, wishes);
		if (kind === 'critter') return critterPrompt(challengeUrl, wishes);
		return agentPrompt(challengeUrl, seconds, wishes);
	});
</script>

<div class="make">
	<p>{current.intro}</p>
	{#if kind !== 'brain'}{@render wishing()}{/if}
	<button class="copy" onclick={() => oncopy(prompt)} data-testid="copy-prompt">Copy prompt</button>
	<p class="hint">
		Give it to an assistant that can run code, such as Claude Code or Codex. {current.hint}
	</p>
	<p class="hint" data-testid="safety">
		<strong>Stay safe:</strong> your AI will run our
		<a
			href="https://github.com/MKaandorp/critter-circuit"
			target="_blank"
			rel="external noreferrer"
		>
			open-source simulator
		</a>. Keep it away from private files, accounts and other people's brains.
	</p>
	<details>
		<summary>Show the prompt</summary>
		<pre data-testid="prompt">{prompt}</pre>
	</details>
	{#if kind === 'brain'}
		<!-- The goal of a brain is clear, so most players don't need this. -->
		<details open={wishes !== ''}>
			<summary>Add a wish for how it moves</summary>
			{@render wishing()}
		</details>
	{/if}
</div>

{#snippet wishing()}
	<textarea
		bind:value={wishes}
		rows="2"
		maxlength="2000"
		aria-label="Your wishes for the {kind}"
		placeholder={current.ideas[0]}
		data-testid="wishes"></textarea>
	<div class="ideas">
		{#each current.ideas as idea (idea)}
			<button onclick={() => (wishes = idea)}>{idea}</button>
		{/each}
	</div>
{/snippet}

<style>
	.make {
		flex: 0 1 auto;
		min-height: 0;
		overflow: auto;
		padding: 0 6px 6px;
		font-size: 13.5px;
		line-height: 1.5;
	}
	p {
		margin: 4px 0 8px;
	}
	textarea {
		width: 100%;
		box-sizing: border-box;
		font: inherit;
		color: inherit;
		border: 1px solid #e4dacb;
		border-radius: 10px;
		padding: 9px 11px;
		resize: vertical;
	}
	.ideas {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		margin: 4px 0 10px;
	}
	button {
		border: 0;
		border-radius: 10px;
		padding: 5px 10px;
		font: inherit;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
		background: #f6f1ea;
		color: inherit;
	}
	button:hover {
		background: #fff0e0;
	}
	.copy {
		background: #ff8a5c;
		color: white;
		font-size: 15px;
		font-weight: 600;
		padding: 8px 14px;
	}
	.copy:hover {
		background: #ff7a48;
	}
	details {
		font-size: 13px;
	}
	details + details {
		margin-top: 4px;
	}
	details textarea {
		margin-top: 6px;
	}
	summary {
		cursor: pointer;
	}
	pre {
		background: #2b2540;
		color: #e9e4ff;
		padding: 10px 12px;
		border-radius: 10px;
		font-size: 12px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.hint {
		opacity: 0.7;
		font-size: 12px;
	}
	.hint a {
		color: inherit;
	}
</style>
