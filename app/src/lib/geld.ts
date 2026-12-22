/** Cent als „38,90 €“. */
export const euro = (cent: number) =>
	new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cent / 100);
