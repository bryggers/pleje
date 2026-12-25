/** Nach einem Update: Der nächste Wechsel lädt die Seite ganz neu, außer er schließt nur ein Blatt. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const updated = { current: false };
vi.mock('$app/state', () => ({ updated, page: { state: {} } }));

const weg = (mehr = {}) => ({ type: 'link', willUnload: false, to: { url: new URL('https://app.example.org/ziel') }, cancel: vi.fn(), ...mehr });
let ort: { href: string };
beforeEach(() => {
	updated.current = true;
	vi.stubGlobal('location', (ort = { href: 'vorher' }));
	vi.stubGlobal('window', { addEventListener: vi.fn() });
});

describe('Neue Fassung', () => {
	it('kommt mit dem nächsten Wechsel, und die alte Seite wechselt nicht erst noch', async () => {
		const { neue_fassung } = await import('#lib/neue_fassung');
		const w = weg();
		neue_fassung(w as never);
		expect([ort.href, w.cancel.mock.calls.length]).toEqual(['https://app.example.org/ziel', 1]);
	});
	it('nimmt einen Schritt zurück im Verlauf nicht zurück', async () => {
		const { neue_fassung } = await import('#lib/neue_fassung');
		const w = weg({ type: 'popstate' });
		neue_fassung(w as never);
		expect([ort.href, w.cancel.mock.calls.length]).toEqual(['https://app.example.org/ziel', 0]);
	});
	it('stört sonst nicht: ohne Update, beim Verlassen, ohne Ziel', async () => {
		const { neue_fassung } = await import('#lib/neue_fassung');
		updated.current = false;
		neue_fassung(weg() as never);
		updated.current = true;
		neue_fassung(weg({ willUnload: true }) as never);
		neue_fassung(weg({ to: null }) as never);
		expect(ort.href).toBe('vorher');
	});
	it('wartet, wenn der Schritt nur ein Blatt schließt: Getipptes bliebe sonst nicht stehen', async () => {
		const { blatt_zuerst } = await import('#lib/zurueck');
		const seite = (blatt: unknown) => vi.stubGlobal('document', { elementFromPoint: () => ({ closest: () => blatt }) });
		seite({ requestClose: vi.fn() });
		expect(blatt_zuerst(weg({ type: 'popstate' }) as never)).toBe(true);
		expect(blatt_zuerst(weg() as never)).toBe(false);
		seite(null);
		expect(blatt_zuerst(weg({ type: 'popstate' }) as never)).toBe(false);
	});
});
