/**
 * Schieben wie in einer iOS-Navigation, aus Styr übernommen (dort
 * lib/uebergang.ts, 2026-12-05).
 *
 * Geht es eine Ebene tiefer (Geräte → ein Gerät), schiebt sich die neue Seite
 * von rechts herein, die alte rückt ein Stück nach links und dunkelt ab.
 * Zurück läuft es umgekehrt. Tabs wechseln ohne Bewegung, wie im System.
 * Bei „Bewegung reduzieren“ gar nicht.
 *
 * Die Zurück-Wischgeste vom Rand animiert Safari selbst. Damit es nicht
 * doppelt schiebt, bewegt sich ein Zurück aus der Geschichte nur, wenn es
 * vom Knopf „‹ …“ kam (`zurueck_per_knopf()`) oder der Browser sagt, dass
 * er selbst nichts gezeigt hat (`hasUAVisualTransition === false`).
 */
import type { onNavigate } from '$app/navigation';
import { ohne_basis } from './pfad';

type OnNavigate = Parameters<Parameters<typeof onNavigate>[0]>[0];

let per_knopf = false;
let ua_zeigt: boolean | undefined;

/** Vor `history.back()` aus einem Zurück-Knopf aufrufen. */
export function zurueck_per_knopf() {
	per_knopf = true;
}

if (typeof window !== 'undefined') {
	window.addEventListener(
		'popstate',
		(e) => {
			ua_zeigt = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
		},
		{ capture: true }
	);
}

/** Ebene einer Seite: die vier Bereiche oben, ein Gerät, ein Monat und die Einstellungen darunter, die Aufkleber noch tiefer. */
export function ebene(pfad: string): number {
	if (pfad.startsWith('/aufkleber')) return 3;
	if (/^\/(geraete\/.|faellig\/jahr\/.|einstellungen)/.test(pfad)) return 2;
	return 1;
}

/** Für `onNavigate` im Layout. */
export function uebergang(nav: OnNavigate) {
	const knopf = per_knopf;
	per_knopf = false;
	const ua = ua_zeigt;
	ua_zeigt = undefined;

	const doc = document as Document & {
		startViewTransition?: (f: () => Promise<void>) => { finished: Promise<void> };
	};
	if (!doc.startViewTransition) return;
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	if (!nav.from || !nav.to || nav.from.url.origin !== nav.to.url.origin) return;

	const von = ebene(ohne_basis(nav.from.url.pathname));
	const nach = ebene(ohne_basis(nav.to.url.pathname));
	if (von === nach) return;
	if (nav.type === 'popstate' && !knopf && ua !== false) return;

	const richtung = nach > von ? 'vor' : 'zurueck';
	return new Promise<void>((bereit) => {
		document.documentElement.dataset.richtung = richtung;
		const t = doc.startViewTransition!(async () => {
			bereit();
			await nav.complete;
		});
		t.finished.finally(() => delete document.documentElement.dataset.richtung);
	});
}
