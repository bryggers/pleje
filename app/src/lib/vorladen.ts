/**
 * Lädt eine Seite vor, sobald der Finger auf ihrer Zeile kurz ruht.
 *
 * SvelteKit lädt schon beim Aufsetzen (app.html). In einer Liste holte das bei
 * jedem Rollen und jedem Wischen eine Seite, die niemand öffnet, und nach einem
 * Tipp oft noch einmal dieselbe. Wer rollt oder wischt, bewegt den Finger
 * gleich, wer tippt, hält ihn still.
 *
 * Mit der Maus bleibt es, wie es ist: Dort lädt SvelteKit, sobald der Zeiger ruht.
 */
import type { Action } from 'svelte/action';
import { preloadData } from '$app/navigation';

export const RUHT_MS = 40;
/** So weit darf er wandern, ganz still hält ihn niemand. */
export const RUHIG_PX = 6;

export const vorladen: Action<HTMLAnchorElement> = (verweis) => {
	if (!matchMedia('(pointer: coarse)').matches) return;
	verweis.dataset.sveltekitPreloadData = 'false';
	let uhr: ReturnType<typeof setTimeout> | undefined;
	let von = { x: 0, y: 0 };
	const weg = () => clearTimeout(uhr);
	const aufgesetzt = (e: PointerEvent) => {
		weg();
		von = { x: e.clientX, y: e.clientY };
		if (e.isPrimary && e.button === 0) uhr = setTimeout(() => void preloadData(verweis.href).catch(() => undefined), RUHT_MS);
	};
	const bewegt = (e: PointerEvent) => {
		if (Math.hypot(e.clientX - von.x, e.clientY - von.y) > RUHIG_PX) weg();
	};
	verweis.addEventListener('pointerdown', aufgesetzt);
	verweis.addEventListener('pointermove', bewegt);
	// Losgelassen ist es ein Tipp, dann lädt die Seite selbst. Abgebrochen hat die Liste zu rollen begonnen.
	for (const art of ['pointerup', 'pointercancel', 'pointerleave']) verweis.addEventListener(art, weg);
	return { destroy: weg };
};
