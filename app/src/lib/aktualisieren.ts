/** Was „Ziehen zum Aktualisieren“ (components/Aktualisieren.svelte) in Pleje tut, und wo. */
import { alles_laden } from './nachlesen';
import { keine_verbindung } from './netz';
import { ohne_basis } from './pfad';

/** Die vier Bereiche der Tab-Leiste, ihre Unterseiten und die Einstellungen. */
const BEREICHE = ['/faellig', '/geraete', '/batterien', '/material', '/einstellungen'];

export const erlaubt = (weg: string) => BEREICHE.some((b) => ohne_basis(weg).startsWith(b));
/** `true`, wenn es frisch dasteht. Ohne Verbindung bleibt stehen, was da ist. */
export const laden = async (): Promise<unknown> => (await alles_laden()) || keine_verbindung();
