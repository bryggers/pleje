/**
 * Beim Beenden (`docker compose up` spielt eine neue Fassung ein): Bleibt etwas offen, läuft der Server weiter, bis Docker
 * ihn nach zehn Sekunden abbricht, und so lange ist Pleje weg.
 */
import { afterEach, expect, test, vi } from 'vitest';
import { db_schliessen } from '#lib/server/db';
import { init } from '../src/hooks.server';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

test('Erst enden die offenen Seiten, dann die Verbindungen zur Datenbank', () => {
	vi.useFakeTimers();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	const horcht = vi.spyOn(process, 'once').mockReturnThis();
	void init();
	expect(horcht.mock.calls.map(([wann]) => String(wann))).toEqual(['SIGTERM', 'SIGINT', 'sveltekit:shutdown']);
	expect(db_schliessen).not.toHaveBeenCalled();
	(horcht.mock.calls[2][1] as () => void)();
	expect(db_schliessen).toHaveBeenCalledOnce();
});
