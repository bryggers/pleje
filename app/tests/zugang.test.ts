import { describe, expect, it } from 'vitest';
import { adresse_glatt, ha_deuten, styr_deuten } from '../src/lib/zugang';

describe('Adresse', () => {
	it('ergänzt https und lässt den Pfad weg', () => {
		expect(adresse_glatt(' styr.example.net/liste ')).toBe('https://styr.example.net');
		expect(adresse_glatt('http://127.0.0.1:5197/')).toBe('http://127.0.0.1:5197');
		expect(adresse_glatt('styr:3000')).toBe('https://styr:3000');
	});
	it('nimmt nur http ohne Zugangsdaten', () => {
		for (const t of ['', 'zwei worte', 'ftp://styr', 'javascript://x', 'https://a:b@styr.example.net']) expect(adresse_glatt(t)).toBeNull();
	});
});

describe('Antwort von Styr, /api/v1/info', () => {
	const info = { version: '1.2', instanz_id: 'x', haushalt_name: null };
	it('erkennt Styr', () => {
		expect(styr_deuten(200, info)).toEqual({ stand: 'verbunden', version: '1.2', name: null, instanz_id: 'x', link: null });
	});
	it('sagt, woran es liegt', () => {
		const text = (s: number, d: unknown = null) => JSON.stringify(styr_deuten(s, d));
		expect(text(401)).toContain('kennt diesen Schlüssel nicht');
		expect(text(403)).toContain('Haushalt');
		expect(text(302)).toContain('leitet weiter');
		expect(text(502)).toContain('502');
		expect(text(200)).toContain('kein Styr');
		expect(text(200, { version: '1' })).toContain('kein Styr');
		expect(text(404, info)).toContain('kein Styr');
	});
});

describe('Antwort von Home Assistant, /api/config', () => {
	const config = { version: '2026.12.2', location_name: 'Zuhause', components: ['battery_notes'], state: 'RUNNING' };
	it('erkennt Home Assistant', () => {
		expect(ha_deuten(200, config)).toEqual({ stand: 'verbunden', version: '2026.12.2', name: 'Zuhause', instanz_id: null, link: null });
	});
	it('sagt, woran es liegt', () => {
		const text = (s: number, d: unknown = null) => JSON.stringify(ha_deuten(s, d));
		expect(text(401)).toContain('kennt diesen Token nicht');
		expect(text(403)).toContain('weist Pleje ab');
		expect(text(302)).toContain('leitet weiter');
		expect(text(502)).toContain('502');
		expect(text(404, config)).toContain('kein Home Assistant');
		// Styr hat auch eine Version, ist aber kein Home Assistant.
		expect(text(200, { version: '1.2', instanz_id: 'x' })).toContain('kein Home Assistant');
	});
});
