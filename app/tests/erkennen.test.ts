import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({}));
vi.mock('#lib/server/db', () => ({ db: {} }));
const { spruenge } = await import('#lib/server/erkennen');

describe('Sprünge erkennen', () => {
	it('Countdown springt nach dem Entkalken hoch', () => {
		expect(spruenge([[1, 3], [2, 2], [3, 200], [4, 199]], 'ab', 5, 40)).toEqual([3]);
	});
	it('Verschleiß fällt nach dem Tausch, Rauschen zählt nicht', () => {
		expect(spruenge([[1, 86], [2, 84], [3, 87], [4, 0]], 'auf', 5, 40)).toEqual([4]);
	});
	it('Schwanken weit vor der Fälligkeit zählt nicht', () => {
		expect(spruenge([[1, 219], [2, 251], [3, 239], [4, 266], [5, 79], [6, 400]], 'ab', 5, 40)).toEqual([]);
	});
});
