<script lang="ts">
	import { coursePrompt } from '../agent-prompt.ts';

	let { challengeUrl, oncopy }: { challengeUrl: string; oncopy: (prompt: string) => void } =
		$props();
	let wishes = $state('');
	const prompt = $derived(challengeUrl ? coursePrompt(challengeUrl, wishes) : '');
	const ideas = [
		'A narrow temple corridor with stairs, a gap to jump and a low tunnel',
		'An icy downhill slide that ends in rough rocks',
		'An easy course for beginners that gets harder every two metres'
	];
</script>

<h3>Create a course with your AI</h3>
<p>
	Describe the course you want, then give the prompt to an assistant that can run code, such as
	Claude Code or Codex. It builds the course, checks it against your wishes and returns a link.
</p>
<textarea
	bind:value={wishes}
	rows="5"
	maxlength="2000"
	aria-label="Your wishes for the course"
	placeholder={ideas[0]}
	data-testid="course-wishes"></textarea>
<div class="ideas">
	{#each ideas as idea (idea)}
		<button onclick={() => (wishes = idea)}>{idea}</button>
	{/each}
</div>
<button class="copy" onclick={() => oncopy(prompt)} data-testid="copy-course-prompt">
	Copy course prompt
</button>
<details>
	<summary>Show the prompt</summary>
	<pre data-testid="course-prompt">{prompt}</pre>
</details>
<p class="hint">
	The course is made for the creature you have selected. Open the link you get back to try it.
</p>

<style>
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
