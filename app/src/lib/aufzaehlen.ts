/** „A“, „A und B“, „A, B und C“. */
export const aufzaehlen = (w: string[]) => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} und ${w.at(-1)}`);

/** „Salz nachfüllen, Sieb reinigen, Klarspüler nachfüllen und 2 weitere“. Ein einzelnes übriges steht lieber mit da. */
export function die_ersten(w: string[], hoechstens = 3): string {
	return w.length <= hoechstens + 1 ? aufzaehlen(w) : mit_rest(w.slice(0, hoechstens), w.length - hoechstens);
}
export const mit_rest = (w: string[], rest: number): string => aufzaehlen(rest ? [...w, `${rest}\u00a0weitere`] : w);
