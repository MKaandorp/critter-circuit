// Simple feedback controller.
//  - a central pattern generator produces a gait rhythm
//  - joint angle sensors (s.a) close a P-loop on each joint, so commands
//    track the desired angle more accurately than open-loop targets
//  - the gravity sensor (s.g) adds a balance correction that leans the
//    rhythm against the body's tilt
// It is deliberately unoptimized: a starting point, not a winning brain.
var info;
var KP = 0.6; // extra correction per radian of tracking error
var KTILT = 0.8; // balance gain
var FREQ = 1.5;

function init(creature) {
	info = creature;
}

function think(s) {
	var acts = info.actuators;
	var out = [];
	var phase = 2 * Math.PI * FREQ * s.t;
	// Tilt of the root body: gravity in the root frame is [0,-1,0] when level.
	var pitch = s.g ? s.g[0] : 0; // + when nose points down
	for (var i = 0; i < acts.length; i++) {
		var a = acts[i];
		var mid = (a.min + a.max) / 2;
		var half = (a.max - a.min) / 2;
		var desired = Math.sin(-phase + (i % 2) * 1.6 + (i >> 1) * Math.PI * 0.5) * 0.7 - KTILT * pitch;
		var target = mid + desired * half;
		var angle = s.a ? s.a[i] : target;
		var cmd = desired + (KP * (target - angle)) / half;
		out.push(Math.max(-1, Math.min(1, cmd)));
	}
	return out;
}
