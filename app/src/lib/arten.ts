/**
 * Arten von Geräten: Symbol und Farbe der Zeile, wie die farbigen
 * Quadrate in den iOS-Einstellungen. Die Farbe ist nie allein tragend,
 * Name und Raum stehen immer daneben. Weiß auf jeder Fläche mindestens
 * 3:1 (Symbole, keine Schrift).
 */
import type { Symbolname } from './symbole';

export type Art = { name: string; symbol: Symbolname; farbe: string };

export const ARTEN: Record<string, Art> = {
	kueche: { name: 'Küche', symbol: 'art-kueche', farbe: '#8e6a4c' },
	wasser: { name: 'Wasser', symbol: 'art-wasser', farbe: '#2f6fc0' },
	luft: { name: 'Luft', symbol: 'art-luft', farbe: '#4a7fa8' },
	kalt: { name: 'Kühlen', symbol: 'art-kalt', farbe: '#2b8bb3' },
	warm: { name: 'Warmwasser', symbol: 'art-warm', farbe: '#c4552c' },
	rauch: { name: 'Sicherheit', symbol: 'art-rauchmelder', farbe: '#7c7c82' },
	werkzeug: { name: 'Mechanik', symbol: 'art-werkzeug', farbe: '#7a6650' },
	garten: { name: 'Garten', symbol: 'art-garten', farbe: '#4f7f2f' },
	maeher: { name: 'Mähroboter', symbol: 'art-maeher', farbe: '#4f7f2f' },
	saugroboter: { name: 'Saugroboter', symbol: 'art-saugroboter', farbe: '#4a7fa8' },
	aussen: { name: 'Außen', symbol: 'art-regen', farbe: '#5f7391' },
	strom: { name: 'Strom', symbol: 'art-strom', farbe: '#a87b00' },
	server: { name: 'Server', symbol: 'art-server', farbe: '#48484a' },
	funk: { name: 'Funk', symbol: 'art-funk', farbe: '#5856d6' },
	drucker: { name: 'Drucker', symbol: 'art-drucker', farbe: '#636366' },
	batterie: { name: 'Batterie', symbol: 'art-batterie', farbe: '#2f9e44' },
	auto: { name: 'Auto', symbol: 'art-auto', farbe: '#48607a' },
	garagentor: { name: 'Garagentor', symbol: 'art-garagentor', farbe: '#7a6650' },
	rolladen: { name: 'Rollläden', symbol: 'art-rolladen', farbe: '#7a6650' },
	fenster: { name: 'Fenster', symbol: 'art-fenster', farbe: '#3d7f99' },
	kamera: { name: 'Kamera', symbol: 'art-kamera', farbe: '#48484a' },
	solar: { name: 'Solar', symbol: 'art-solar', farbe: '#a87b00' },
	kaffee: { name: 'Kaffee', symbol: 'art-kaffee', farbe: '#8e6a4c' },
	backofen: { name: 'Backofen', symbol: 'art-backofen', farbe: '#8e6a4c' },
	dampfgarer: { name: 'Dampfgarer', symbol: 'art-dampfgarer', farbe: '#8e6a4c' },
	spuelmaschine: { name: 'Spülmaschine', symbol: 'art-spuelmaschine', farbe: '#2f6fc0' },
	waschmaschine: { name: 'Waschmaschine', symbol: 'art-waschmaschine', farbe: '#2f6fc0' },
	trockner: { name: 'Trockner', symbol: 'art-trockner', farbe: '#4a7fa8' },
	dusche: { name: 'Dusche', symbol: 'art-dusche', farbe: '#2f6fc0' },
	einfahrt: { name: 'Einfahrt', symbol: 'art-einfahrt', farbe: '#5f7391' },
	hecke: { name: 'Hecke', symbol: 'art-hecke', farbe: '#4f7f2f' },
	domain: { name: 'Domain', symbol: 'art-domain', farbe: '#48484a' },
	wasserhahn: { name: 'Wasserhahn', symbol: 'art-wasserhahn', farbe: '#5f7391' },
	pumpe: { name: 'Pumpe', symbol: 'art-pumpe', farbe: '#2f6fc0' },
	bewaesserung: { name: 'Bewässerung', symbol: 'art-bewaesserung', farbe: '#4f7f2f' },
	muell: { name: 'Müll', symbol: 'art-muell', farbe: '#5c6b52' },
	haustier: { name: 'Haustier', symbol: 'art-katze', farbe: '#8e6a4c' },
	trinkbrunnen: { name: 'Trinkbrunnen', symbol: 'art-napf', farbe: '#2f6fc0' },
	sonstiges: { name: 'Sonstiges', symbol: 'art-werkzeug', farbe: '#8e8e93' }
};

export const art = (schluessel: string | null | undefined): Art => ARTEN[schluessel ?? ''] ?? ARTEN.sonstiges;
