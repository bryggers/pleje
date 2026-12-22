import type { RequestHandler } from './$types';

/**
 * Web-App-Manifest, dynamisch: Hinter Home Assistant Ingress tragen
 * `start_url`, `scope` und die Symbole den Laufzeit-Pfad (aus Styr).
 */
export const GET: RequestHandler = ({ locals }) => {
	const mit = (p: string) => `${locals.ingressPfad ?? ''}${p}`;
	const symbol = (datei: string, px: number, mehr = {}) => ({ src: mit(`/${datei}`), sizes: `${px}x${px}`, type: 'image/png', ...mehr });
	const manifest = {
		name: 'Pleje',
		short_name: 'Pleje',
		description: 'Pflege von Haus und Technik',
		lang: 'de',
		start_url: mit('/faellig'),
		scope: mit('/'),
		display: 'standalone',
		orientation: 'any',
		background_color: '#f2f2f7',
		theme_color: '#f2f2f7',
		icons: [
			symbol('symbol-180.png', 180),
			symbol('symbol-192.png', 192),
			symbol('symbol-512.png', 512),
			symbol('symbol-512-maskierbar.png', 512, { purpose: 'maskable' })
		]
	};
	return new Response(JSON.stringify(manifest, null, 2), {
		headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' }
	});
};
