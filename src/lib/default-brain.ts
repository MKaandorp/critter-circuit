export const DEFAULT_BRAIN = `// Your creature's brain. think() runs 30 times per simulated second.
// Return one command in [-1, 1] per actuator (see the API tab).
var n = 0;

function init(creature) {
  n = creature.actuators.length;
}

function think(s) {
  var out = [];
  for (var i = 0; i < n; i++) {
    out.push(0.8 * Math.sin(s.t * 7 + i * 1.3));
  }
  return out;
}
`;
