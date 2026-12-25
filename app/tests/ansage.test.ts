/** Was nur zu hören ist (lib/ansage.ts) und wie Zeilen in einem Zug gelesen werden (lib/vorlesen.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dokument, h, type Element } from './kleines_dokument';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('Ansagen', () => {
	let ansagen: (text: string) => void;
	let blatt_geht = false;
	/** Die Zeile, auf der man steht, ist noch zum Server unterwegs. */
	let unterwegs = false;
	beforeEach(async () => {
		vi.useFakeTimers();
		vi.resetModules();
		blatt_geht = unterwegs = false;
		({ ansagen } = await import('#lib/ansage'));
	});
	const seite = (mehr: object) => vi.stubGlobal('document', { querySelector: () => (blatt_geht ? {} : null), activeElement: { closest: () => (unterwegs ? {} : null) }, ...mehr });
	const mit_browser = () => {
		const ariaNotify = vi.fn();
		seite({ ariaNotify });
		return () => ariaNotify.mock.calls.map(([t]) => t);
	};
	/** Ein Gerät ohne `ariaNotify`: Dort zählt, was nacheinander im festen Platz steht. */
	const mit_platz = () => {
		const stand: string[] = [];
		seite({ getElementById: (id: string) => (id === 'ansage' ? { replaceChildren: (t = '') => stand.push(t) } : null) });
		return stand;
	};

	it('gibt sie dem Browser, auch zweimal dieselbe', () => {
		const gesagt = mit_browser();
		for (let i = 0; i < 2; i++) {
			ansagen('Keine Verbindung.');
			vi.advanceTimersByTime(200);
		}
		expect(gesagt()).toEqual(['Keine Verbindung.', 'Keine Verbindung.']);
	});

	it('kommt nach dem Fokus: Sonst schnitte VoiceOver sie mit der neuen Zeile ab', () => {
		const gesagt = mit_browser();
		ansagen('Erledigt.');
		vi.advanceTimersByTime(100);
		expect(gesagt()).toEqual([]);
		vi.advanceTimersByTime(30);
		expect(gesagt()).toEqual(['Erledigt.']);
	});

	it('wartet, bis ein Blatt zu ist, aber nicht ewig', () => {
		const gesagt = mit_browser();
		blatt_geht = true;
		ansagen('Erledigt.');
		vi.advanceTimersByTime(500);
		expect(gesagt()).toEqual([]);
		blatt_geht = false;
		vi.advanceTimersByTime(130);
		expect(gesagt()).toEqual(['Erledigt.']);
		blatt_geht = true;
		ansagen('Hängt.');
		vi.advanceTimersByTime(3000);
		expect(gesagt()).toEqual(['Erledigt.', 'Hängt.']);
	});

	it('wartet auch auf die Zeile, auf der man steht: Geht sie gleich, rückt der Fokus weiter', () => {
		const gesagt = mit_browser();
		unterwegs = true;
		ansagen('Erledigt.');
		vi.advanceTimersByTime(500);
		expect(gesagt()).toEqual([]);
		unterwegs = false;
		vi.advanceTimersByTime(130);
		expect(gesagt()).toEqual(['Erledigt.']);
	});

	it('zwei kurz nacheinander kommen beide an', () => {
		const gesagt = mit_browser();
		ansagen('Zu wenig da.');
		vi.advanceTimersByTime(50);
		ansagen('Rückgängig gemacht.');
		vi.advanceTimersByTime(200);
		expect(gesagt()).toEqual(['Zu wenig da. Rückgängig gemacht.']);
	});

	it('ohne den Browser steht sie im festen Platz, erst geleert und am Ende wieder leer', () => {
		const stand = mit_platz();
		ansagen('Aktualisiert.');
		vi.advanceTimersByTime(100);
		expect(stand).toEqual(['']);
		vi.advanceTimersByTime(30);
		expect(stand).toEqual(['', 'Aktualisiert.']);
		vi.advanceTimersByTime(6000);
		expect(stand).toEqual(['', 'Aktualisiert.', '']);
	});

	it('hört niemand zu, geschieht nichts', () => {
		vi.stubGlobal('document', undefined);
		expect(() => ansagen('Aktualisiert.')).not.toThrow();
	});
});

describe('Felder tragen ihren Namen selbst', () => {
	/** Der Bereich kommt mit seinen Zeilen, `ruhe` lässt ihn nachsehen. */
	async function bereich(...zeilen: Element[]) {
		const b = h('div', ...zeilen);
		const d = dokument(b);
		const { feldnamen } = await import('#lib/vorlesen');
		feldnamen(b as never, undefined as never);
		return { b, d };
	}
	const feld = (e: Element) => e.querySelector('input, select, textarea')!;

	it('der Text daneben ist nur noch fürs Auge', async () => {
		const { b } = await bereich(h('label', h('span', 'Name'), h('input[type=text]')));
		expect(feld(b).attr['aria-label']).toBe('Name');
		expect(b.querySelector('span')!.attr['aria-hidden']).toBe('true');
	});

	it('mehrere Texte werden einer', async () => {
		const { b } = await bereich(h('label', h('span', 'Foto wählen'), h('span', '1 von 5'), h('input[type=file]')));
		expect(feld(b).attr['aria-label']).toBe('Foto wählen, 1 von 5');
	});

	it('das Label für den spürbaren Tipp bleibt, wie es ist', async () => {
		const { b } = await bereich(h('button', 'Bestellt', h('label.spuerbar[aria-hidden=true]', h('input[type=checkbox]'))));
		expect(feld(b).attr['aria-label']).toBeUndefined();
	});

	it('ändert sich der Text, ändert sich der Name mit', async () => {
		const { b, d } = await bereich(h('label', h('span', 'Token'), h('input[type=password]')));
		b.querySelector('span')!.childNodes = ['Schlüssel'];
		d.setzen(b, 'geaendert', '');
		await d.ruhe();
		expect(feld(b).attr['aria-label']).toBe('Schlüssel');
	});
});
