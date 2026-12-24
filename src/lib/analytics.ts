/**
 * Cloudflare Web Analytics: counts visits, without cookies. It drops the part of
 * the address after the #, so it doesn't receive courses, critters or brains.
 *
 * Only on the live site, so tests, local builds and forks aren't counted.
 */
export function countVisit(): void {
	if (location.hostname !== 'mkaandorp.github.io') return;
	const script = document.createElement('script');
	script.type = 'module';
	script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
	// Without `spa: false`, every change of the part after the # counts as a visit.
	script.dataset.cfBeacon = JSON.stringify({
		token: '5e42be4f988b4826b4fda579becffffe',
		spa: false
	});
	document.head.append(script);
}
