<script lang="ts">
	import { speciesName } from '../../../packages/identity/index.ts';
	import type { CreatureDef, WorldDef } from '../../../packages/challenges/index.ts';

	let { creature, world }: { creature: CreatureDef; world: WorldDef } = $props();
	const hinges = $derived(creature.joints.filter((j) => j.type === 'hinge'));
	const s = $derived(creature.sensors);
</script>

<h3>Brain API</h3>
<pre><code
		>function init(creature) &#123; /* optional */ &#125;
function think(s) &#123; return [/* {hinges.length} numbers in [-1, 1] */]; &#125;</code
	></pre>
<p>
	<code>think</code> runs {world.sim.brainHz}× per simulated second for {world.sim.duration} s. Command
	<code>-1</code>
	targets a joint's minimum angle, <code>+1</code> its maximum, <code>0</code> the middle. NaN or
	missing values become 0; out-of-range values are clamped. Brains run in a QuickJS sandbox: no DOM,
	network, timers or <code>Date</code>; <code>Math.random</code> is seeded.
</p>

<h3>Score</h3>
<p>
	Forward displacement (m) of the centre of mass along +X after {world.sim.duration} s. Backwards counts
	negative.
</p>

<h3>State <code>s</code></h3>
<table>
	<tbody>
		<tr><td><code>t</code></td><td>time (s)</td></tr>
		<tr><td><code>dt</code></td><td>{(1 / world.sim.brainHz).toFixed(4)} s</td></tr>
		{#if s.a}<tr><td><code>a[i]</code></td><td>joint angles (rad), actuator order</td></tr>{/if}
		{#if s.v}<tr><td><code>v[i]</code></td><td>joint angular velocities (rad/s)</td></tr>{/if}
		{#if s.c.length}<tr>
				<td><code>c[k]</code></td><td>
					contact 0/1: {s.c.map((i) => creature.bodies[i].name).join(', ')}
				</td>
			</tr>{/if}
		{#if s.g}<tr>
				<td><code>g</code></td><td>gravity direction in body frame ([0,-1,0] = level)</td>
			</tr>{/if}
		{#if s.w}<tr><td><code>w</code></td><td>angular velocity in body frame (rad/s)</td></tr>{/if}
		{#if s.d}<tr><td><code>d</code></td><td>objective direction in body frame</td></tr>{/if}
		{#if s.r.length}<tr>
				<td><code>r[k]</code></td><td>
					distance sensors (m): {s.r
						.map((r) => `${creature.bodies[r.body].name} ≤${r.range} m`)
						.join(', ')}
				</td>
			</tr>{/if}
		{#if s.acc}<tr>
				<td><code>acc</code></td><td>
					acceleration in body frame (m/s², without gravity): speeding up or slowing down
				</td>
			</tr>{/if}
		{#if s.load.length}<tr>
				<td><code>load[k]</code></td><td>
					force on limb (N): {s.load.map((i) => creature.bodies[i].name).join(', ')}
				</td>
			</tr>{/if}
	</tbody>
</table>

<h3>Actuators ({speciesName(creature)})</h3>
<table>
	<thead><tr><th>#</th><th>joint</th><th>range °</th><th>torque</th></tr></thead>
	<tbody>
		{#each hinges as j, i (j.name)}
			{#if j.type === 'hinge'}
				<tr><td>{i}</td><td>{j.name}</td><td>{j.min} … {j.max}</td><td>{j.torque} N·m</td></tr>
			{/if}
		{/each}
	</tbody>
</table>
<p class="hint">
	Coordinates: +Y up, +X forward, +Z right. Positive joint angles follow the right-hand rule around
	the joint axis.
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
		overflow: auto;
	}
	table {
		border-collapse: collapse;
		width: 100%;
		font-size: 12.5px;
	}
	td,
	th {
		text-align: left;
		padding: 3px 6px;
		border-bottom: 1px solid #f1eadf;
	}
	.hint {
		opacity: 0.7;
		font-size: 12px;
	}
</style>
