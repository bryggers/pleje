import { describe, expect, it } from 'vitest';
import { adresse_glatt, ha_deuten, host_glatt, im_browser_erreichbar, link_glatt, styr_deuten } from '../src/lib/zugang';

describe('Adresse', () => {
	it('ergänzt https und lässt den Pfad weg', () => {
		expect(adresse_glatt(' styr.example.net/liste ')).toBe('https://styr.example.net');
		expect(adresse_glatt('http://127.0.0.1:5197/')).toBe('http://127.0.0.1:5197');
		expect(adresse_glatt('styr:3000')).toBe('https://styr:3000');
	});
	it('verwechselt die Seitenleiste von Home Assistant nicht mit einem App-Server', () => {
		for (const pfad of ['/api/hassio_ingress/sitzung/heute', '/app/abc_styr', '/hassio/ingress/abc_styr', '/ingress/abc_styr', '/caed59fb_styr', '/local_styr/heute']) {
			expect(adresse_glatt('https://ha.example.net' + pfad), pfad).toBeNull();
			expect(adresse_glatt('ha.example.net' + pfad), pfad).toBeNull();
		}
		expect(link_glatt('https://ha.example.net/api/hassio_ingress/sitzung/heute')).toBeNull();
		expect(link_glatt('https://ha.example.net/app/abc_styr')).toBe('https://ha.example.net/app/abc_styr');
	});
	it('nimmt für Home Assistant selbst auch einen Link aus der Seitenleiste', () => {
		for (const pfad of ['', '/app/abc_styr', '/caed59fb_styr', '/api/hassio_ingress/sitzung/heute']) expect(host_glatt('https://ha.example.net' + pfad), pfad).toBe('https://ha.example.net');
		expect(host_glatt('https://a:b@ha.example.net')).toBeNull();
	});
	it('führt nicht auf Namen, die nur das Docker-Netz kennt', () => {
		for (const x of ['http://styr:3000', 'http://58ade7f9-pleje:3000', 'http://homeassistant:8123']) expect(im_browser_erreichbar(x), x).toBe(false);
		for (const x of ['https://styr.example.net', 'http://192.168.1.20:3000', 'http://localhost:3000', 'http://[fd00::1]:3000', 'http://nas.local:3000']) expect(im_browser_erreichbar(x), x).toBe(true);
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
