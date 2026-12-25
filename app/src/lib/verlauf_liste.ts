/** Der Verlauf als Liste, die beim Rollen nachkommt: der ganze unter „Fällig“ und der eines Geräts. */
import { Nachschub } from './nachschub.svelte';
import type { Stueck } from './nachschub';
import { pfad } from './pfad';

type Zeile = { schluessel: string; am: string };

export const verlauf_liste = <Z extends Zeile>(erstes: () => Stueck<Z>, geraet: () => number | null = () => null) =>
	new Nachschub<Z>({
		zu: () => `verlauf ${geraet() ?? ''}`,
		erstes,
		stelle: (z) => z.am,
		schluessel: (z) => z.schluessel,
		async holen(vor, bis) {
			const p = new URLSearchParams({ vor, ...(bis === undefined ? {} : { bis: bis ?? '' }), ...(geraet() ? { geraet: String(geraet()) } : {}) });
			const r = await fetch(pfad(`/faellig/verlauf/mehr?${p}`));
			if (!r.ok) throw new Error(String(r.status));
			return r.json();
		}
	});
