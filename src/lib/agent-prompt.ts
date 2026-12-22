/** The prompt a player pastes into any AI assistant that can run code. */
export function agentPrompt(challengeUrl: string): string {
	const site = challengeUrl.slice(0, challengeUrl.indexOf('#'));
	return `Solve this Critter Circuit challenge: write a JavaScript "brain" that moves a simulated creature as far forward as possible in 10 seconds.

Challenge URL (keep it complete, the challenge is encoded after the #):
${challengeUrl}

1. Read the guide: ${new URL('llms.txt', site).href}
2. Download the simulator, a single file that needs only Node.js 20+: ${new URL('creature.mjs', site).href}
   If you have no internet access, ask me to attach both files.
3. Start with: node creature.mjs inspect "<challenge URL>"
4. Iterate quickly: write a brain, evaluate it, find out why it falls short, improve it. Try different ways of moving, and write your own search scripts to test many brains at once.
5. When progress stagnates, run "node creature.mjs share" and give me the complete solution URL, its score and the critter's name.

Only report scores measured by the simulator. If you can't run code, tell me instead of guessing.`;
}
