import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { defineConfig, type Plugin } from 'vite';

/**
 * SvelteKit 3 schreibt bei öffentlichen Env-Variablen `from "/_app/env.js"`
 * in den gebauten Service Worker. Relativ geht derselbe Bau unter `/` und
 * hinter Home Assistant Ingress (aus Styr).
 */
function service_worker_relativ(): Plugin {
	return {
		name: 'pleje-service-worker-relativ',
		enforce: 'post',
		generateBundle(_options, bundle) {
			const sw = bundle['service-worker.js'];
			if (sw && sw.type === 'chunk') sw.code = sw.code.replace(/(from\s*["'])\/_app\/env\.js(["'])/g, '$1./_app/env.js$2');
		}
	};
}

/**
 * Seit SvelteKit 3 steht die Kit-Konfiguration hier statt in einer
 * eigenen svelte.config.js.
 */
export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			// Die Herkunft prüft hooks.server.ts (`csrf_erlaubt()`): streng gegen
			// die eigene Adresse, hinter Ingress gegen die weitergeleitete.
			csrf: { trustedOrigins: ['*'] },
			// Angemeldet wird in routes/+layout.svelte, nur außerhalb von
			// Ingress: Home Assistant liefert dort keine Service Worker aus.
			serviceWorker: { register: false }
		}),
		service_worker_relativ()
	],
	server: { host: '127.0.0.1', port: 5195 }
});
