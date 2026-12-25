/** Zahl und Einheit bleiben in einer Zeile (lib/umbruch.ts). `~` steht hier für das geschützte Leerzeichen. */
import { describe, expect, it } from 'vitest';
import { fest, schlicht } from '#lib/umbruch';

const lesbar = (s: string) => s.replaceAll('\u00a0', '~');

describe('fest', () => {
	it.each([
		['Trommel bei 60 Grad reinigen', 'Trommel bei 60~Grad reinigen'],
		['Bei 60 °C eine Stunde, dann 5 Min. abkühlen', 'Bei 60~°C eine Stunde, dann 5~Min. abkühlen'],
		['Vordruck 1,5 bar, 3 Liter nachfüllen', 'Vordruck 1,5~bar, 3~Liter nachfüllen'],
		['Filter war zu 80 % zu, 38,90 € bei Anna', 'Filter war zu 80~% zu, 38,90~€ bei Anna'],
		['Öl 5W-30, nach 2 Wochen nachsehen', 'Öl 5W-30, nach 2~Wochen nachsehen'],
		['1 × Filter G4 abgezogen, noch 2 da.', '1 × Filter G4 abgezogen, noch 2~da.']
	])('%s', (roh, soll) => {
		expect(lesbar(fest(roh))).toBe(soll);
		expect(schlicht(fest(roh))).toBe(roh);
	});

	it('lässt alles andere, wie es kam', () => {
		for (const s of ['Filter G4 tauschen', '2 Glühbirnen', 'Raum 2 hat 4 Türen', 'Kapitel 3 lesen', '10 Meterstäbe', '']) expect(fest(s)).toBe(s);
	});
});
