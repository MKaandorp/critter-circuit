/** Moves any critter gently without making it fall: a calm start for a body without a brain. */
export const DEFAULT_BRAIN = `// This critter's brain. think() runs 30 times per simulated second.
// Return one command in [-1, 1] per joint (see "Help" below).
var n = 0;

function init(creature) {
  n = creature.actuators.length;
}

function think(s) {
  var out = [];
  var start = Math.min(1, s.t);
  for (var i = 0; i < n; i++) {
    out.push(0.35 * start * Math.sin(s.t * 3 + i * Math.PI));
  }
  return out;
}
`;

/** The first thing visitors see: a run for the four-legged example critter. */
export const RUNNING_BRAIN = `// This critter's brain. think() runs 30 times per simulated second.
// Return one command in [-1, 1] per joint (see "Help" below).
function think(s) {
  var out = [];
  for (var leg = 0; leg < 4; leg++) {
    // Diagonal legs move together.
    var phase = s.t * 10.5 + (leg === 0 || leg === 3 ? 0 : Math.PI);
    out.push(0.94 * Math.sin(phase) - 0.09); // hip
    out.push(1.35 * Math.sin(phase - 3.65) + 0.33); // knee
  }
  return out;
}
`;
