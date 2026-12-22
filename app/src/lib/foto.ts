/** Ein Foto vor dem Hochladen verkleinern: JPEG, lange Kante 1600 px oder kleiner. */
import { FOTO_BYTES_MAX } from './anleitung';

export async function verkleinern(datei: File): Promise<Blob | null> {
	const bild = await createImageBitmap(datei, { imageOrientation: 'from-image' }).catch(() => null);
	if (!bild) return null;
	const flaeche = document.createElement('canvas');
	for (const kante of [1600, 1200, 900, 600]) {
		const faktor = Math.min(1, kante / Math.max(bild.width, bild.height));
		flaeche.width = Math.round(bild.width * faktor);
		flaeche.height = Math.round(bild.height * faktor);
		const stift = flaeche.getContext('2d')!;
		// Durchsichtiges würde in JPEG schwarz.
		stift.fillStyle = '#fff';
		stift.fillRect(0, 0, flaeche.width, flaeche.height);
		stift.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
		const b = await new Promise<Blob | null>((r) => flaeche.toBlob(r, 'image/jpeg', 0.8));
		if (b && b.size <= FOTO_BYTES_MAX) return b;
	}
	return null;
}
