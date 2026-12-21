// Basic periodic controller: every actuator follows a sine wave with a
// per-joint phase offset. Works with any creature; tune FREQ, AMP and PHASE.
var FREQ = 1.2; // Hz
var AMP = 0.8; // fraction of each joint's range
var PHASE = 1.3; // radians between consecutive actuators
var n = 0;

function init(creature) {
	n = creature.actuators.length;
}

function think(s) {
	var out = [];
	var w = 2 * Math.PI * FREQ * s.t;
	for (var i = 0; i < n; i++) out.push(AMP * Math.sin(w + i * PHASE));
	return out;
}
