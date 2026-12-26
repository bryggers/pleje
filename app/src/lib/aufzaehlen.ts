/** „A“, „A und B“, „A, B und C“. */
export const aufzaehlen = (w: string[]) => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} und ${w.at(-1)}`);
