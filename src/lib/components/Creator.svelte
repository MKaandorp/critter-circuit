<script lang="ts">
	import { coursePrompt, critterPrompt } from '../agent-prompt.ts';

	type Kind = 'course' | 'critter';

	let { challengeUrl, oncopy }: { challengeUrl: string; oncopy: (prompt: string) => void } =
		$props();

	const KINDS = {
		course: {
			label: 'Course',
			prompt: coursePrompt,
			ideas: [
				'A narrow temple corridor with stairs, a gap to jump and a low tunnel',
				'An icy downhill slide that ends in rough rocks',
				'An easy course for beginners that gets harder every two metres'
			],
			hint: 'The course is made for the creature you have selected. Open the link you get back to try it.'
		},
		critter: {
			label: 'Critter',
			prompt: critterPrompt,
			ideas: [
				'A long-necked dinosaur with four sturdy legs and a swinging tail',
				'A crab with six legs that walks sideways and has two big claws',
				'A small frog with strong back legs that is built for jumping'
			],
			hint: 'The link opens your critter on the world you have selected. Its name and main colour follow from its body and brain, so you cannot choose those.'
		}
	};

	let kind = $state<Kind>('course');
	const wishes = $state<Record<Kind, string>>({ course: '', critter: '' });
	const current = $derived(KINDS[kind]);
	const prompt = $derived(challengeUrl ? current.prompt(challengeUrl, wishes[kind]) : '');
</script>

<div class="kinds">
	{#each Object.entries(KINDS) as [id, { label }] (id)}
		<button
			class={{ on: kind === id }}
			aria-pressed={kind === id}
			onclick={() => (kind = id as Kind)}
		>
			{label}
		</button>
	{/each}
</div>
<h3>Create a {kind} with your AI</h3>
<p>
	Describe the {kind} you want, then give the prompt to an assistant that can run code, such as Claude
	Code or Codex. It builds the {kind}, checks it against your wishes and returns a link.
</p>
<textarea
	bind:value={wishes[kind]}
	rows="5"
	maxlength="2000"
	aria-label="Your wishes for the {kind}"
	placeholder={current.ideas[0]}
	data-testid="wishes"></textarea>
<div class="ideas">
	{#each current.ideas as idea (idea)}
		<button onclick={() => (wishes[kind] = idea)}>{idea}</button>
	{/each}
</div>
<button class="copy" onclick={() => oncopy(prompt)} data-testid="copy-create-prompt">
	Copy {kind} prompt
</button>
<details>
	<summary>Show the prompt</summary>
	<pre data-testid="create-prompt">{prompt}</pre>
</details>
<p class="hint">{current.hint}</p>

<style>
	.kinds {
		display: flex;
		gap: 6px;
		margin-top: 14px;
	}
	.kinds button {
		font-size: 14px;
		font-weight: 600;
		padding: 7px 14px;
	}
	.kinds button.on {
		background: #2b2540;
		color: white;
	}
	h3 {
		font-size: 13px;
		text-transform: uppercase;
		letter-spacing: 0.07em;
		margin: 16px 0 6px;
		opacity: 0.7;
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
		gap: 6px;
		margin: 8px 0 14px;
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
		margin-top: 14px;
		font-size: 13px;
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
</style>
