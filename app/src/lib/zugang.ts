/** Verbindungen zu Home Assistant, Styr und Vink: Adresse und Prüfergebnis, rein und getestet. */

export type Dienst = 'ha' | 'styr' | 'vink';

export type Stand =
	| { stand: 'aus' }
	| {
			stand: 'verbunden';
			version: string | null;
			name: string | null;
			/** Kennung und Browser-Adresse, von Styr und Vink. */
			instanz_id: string | null;
			link: string | null;
	  }
	| { stand: 'fehler'; fehler: string };

/** „styr.example.net/liste“ → „https://styr.example.net“; null, wenn es keine Adresse ist. */
export function adresse_glatt(roh: string): string | null {
	const t = roh.trim();
	if (!t || /\s/.test(t)) return null;
	try {
		const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
		return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname && !u.username && !u.password ? u.origin : null;
	} catch {
		return null;
	}
}

/**
 * Ein Link, wie ihn eine andere App nennt: Er landet später in einem
 * `href`, deshalb nur http und https. Mit Pfad, denn in Home Assistant
 * wohnt eine App unter `/app/…`.
 */
export function link_glatt(roh: string | null | undefined): string | null {
	try {
		const u = new URL(roh ?? '');
		return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href.replace(/\/$/, '') : null;
	} catch {
		return null;
	}
}

const fehler = (text: string): Stand => ({ stand: 'fehler', fehler: text });
const text = (w: unknown) => (typeof w === 'string' && w ? w : null);
const objekt = (d: unknown) => (d && typeof d === 'object' ? (d as Record<string, unknown>) : null);

/** Was eine Antwort von Styrs `/api/v1/info` heißt. */
export function styr_deuten(status: number, daten: unknown): Stand {
	if (status === 401) return fehler('Styr kennt diesen Schlüssel nicht.');
	if (status === 403) return fehler('Der Schlüssel gilt nur für die Einkaufsliste. Er braucht den Bereich „Haushalt“.');
	if (status >= 300 && status < 400) return fehler('Die Adresse leitet weiter. Bitte die Adresse von Styr selbst angeben.');
	if (status >= 500) return fehler(`Styr meldet einen Fehler (${status}).`);
	const d = objekt(daten);
	// Auch Vink und Pleje haben eine Kennung. Ältere Fassungen von Styr nennen `app` noch nicht.
	if (status !== 200 || !d || typeof d.instanz_id !== 'string' || (d.app ?? 'styr') !== 'styr') return fehler('Unter dieser Adresse antwortet kein Styr.');
	return { stand: 'verbunden', version: text(d.version), name: text(d.haushalt_name), instanz_id: d.instanz_id, link: text(d.link) };
}

/** Was eine Antwort von Vinks `/api/v1/info` heißt. Dafür genügt ein Schlüssel, der nur melden darf. */
export function vink_deuten(status: number, daten: unknown): Stand {
	if (status === 401) return fehler('Vink kennt diesen Schlüssel nicht.');
	if (status === 403) return fehler('Dieser Schlüssel darf in Vink nichts melden.');
	if (status >= 300 && status < 400) return fehler('Die Adresse leitet weiter. Bitte die Adresse von Vink selbst angeben.');
	if (status >= 500) return fehler(`Vink meldet einen Fehler (${status}).`);
	const d = objekt(daten);
	if (status !== 200 || d?.app !== 'vink') return fehler('Unter dieser Adresse antwortet kein Vink.');
	return { stand: 'verbunden', version: text(d.version), name: text(d.haushalt_name), instanz_id: text(d.instanz_id), link: text(d.link) };
}

/** Was eine Antwort von `/api/config` in Home Assistant heißt. */
export function ha_deuten(status: number, daten: unknown): Stand {
	if (status === 401) return fehler('Home Assistant kennt diesen Token nicht.');
	if (status === 403) return fehler('Home Assistant weist Pleje ab (403), oft nach zu vielen falschen Versuchen.');
	if (status >= 300 && status < 400) return fehler('Die Adresse leitet weiter. Bitte die Adresse von Home Assistant selbst angeben.');
	if (status >= 500) return fehler(`Home Assistant meldet einen Fehler (${status}).`);
	const d = objekt(daten);
	if (status !== 200 || !d || typeof d.version !== 'string' || !Array.isArray(d.components)) return fehler('Unter dieser Adresse antwortet kein Home Assistant.');
	return { stand: 'verbunden', version: d.version, name: text(d.location_name), instanz_id: null, link: null };
}
