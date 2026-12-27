/** Nach einer Änderung rückt oft etwas anderes an dieselbe Stelle (lib/tippen.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fleck = vi.hoisted(() => ({ selber: false }));
vi.mock('#lib/doppelklick', () => ({ selber_fleck: () => fleck.selber }));
const { einzeln, gelesen, GLEITET_MS, nachfragen } = await import('#lib/tippen');

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('Mehrere abhaken', () => {
	/** Klickt nach und nach und sagt, was gezählt hat. Der Server braucht je 50 ms. */
	let gleitet = 0;
	afterEach(() => void (gleitet = 0));
	async function klicken(takt: number, selber: boolean, ...was: number[]) {
		fleck.selber = selber;
		const getan: number[] = [];
		const knopf = einzeln(gleitet);
		for (const id of was) {
			void knopf(id, async () => {
				getan.push(id);
				await new Promise((r) => setTimeout(r, 50));
			});
			await vi.advanceTimersByTimeAsync(takt);
		}
		return getan;
	}
	it('wer zügig zum nächsten Knopf geht, wird nicht überhört', async () => {
		expect(await klicken(400, false, 1, 2, 3)).toEqual([1, 2, 3]);
	});
	it('wer noch auf das zielte, was eben dort stand, schon', async () => {
		expect(await klicken(200, false, 1, 2)).toEqual([1]);
	});
	it('gleiten die Zeilen erst noch, zählt die Zeit danach', async () => {
		gleitet = GLEITET_MS;
		expect(await klicken(500, false, 1, 2)).toEqual([1]);
		expect(await klicken(700, false, 1, 2)).toEqual([1, 2]);
	});
	it('am selben Fleck war es vielleicht nur Ungeduld: Da gilt es erst etwas später', async () => {
		expect(await klicken(500, true, 1, 2)).toEqual([1]);
		expect(await klicken(700, true, 1, 2)).toEqual([1, 2]);
	});
	it('dasselbe geht nicht zweimal zugleich, etwas anderes schon', async () => {
		expect(await klicken(20, false, 1, 1, 2)).toEqual([1, 2]);
	});
});

it('eine Rückfrage muss man lesen können, ehe der zweite Tipp gilt', () => {
	nachfragen();
	vi.advanceTimersByTime(500);
	expect(gelesen()).toBe(false);
	vi.advanceTimersByTime(200);
	expect(gelesen()).toBe(true);
});
