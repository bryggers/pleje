/**
 * Wie tief eine Seite liegt, danach richtet sich, wohin es schiebt (uebergang.ts): die
 * Bereiche oben, ein Gerät, ein Monat und die Einstellungen darunter, die Aufkleber noch tiefer.
 */
import { ohne_basis } from './pfad';

export const ort = (u: URL) => ohne_basis(u.pathname);

export function ebene(pfad: string): number {
	if (pfad.startsWith('/aufkleber')) return 3;
	if (/^\/(geraete\/.|faellig\/jahr\/.|einstellungen)/.test(pfad)) return 2;
	return 1;
}

/** Wechsel in der Tiefe, bei denen sich trotzdem nichts bewegt. */
export const ohne_bewegung = (_von: string, _nach: string) => false;
