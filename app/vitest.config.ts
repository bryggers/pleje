import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const hier = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Ohne das SvelteKit-Plugin (Muster aus Styr): Tests mit Datenbank laufen
 * gegen PGlite im Speicher mit denselben Migrationen wie im Betrieb, nie
 * gegen eine echte Datenbank (tests/setup.ts).
 */
export default defineConfig({
	// tsconfig.json erbt von $app/tsconfig, das nur das SvelteKit-Plugin kennt.
	oxc: { tsconfig: false } as never,
	resolve: {
		alias: {
			'#lib': hier('./src/lib'),
			'$app/env/private': hier('./tests/umgebung.ts'),
			'$app/env/public': hier('./tests/umgebung.ts'),
			// Nach den beiden oben: Vite nimmt den ersten passenden Eintrag.
			'$app/env': hier('./tests/app_env.ts')
		}
	},
	test: {
		include: ['tests/**/*.test.ts'],
		env: { TZ: 'Europe/Berlin' },
		setupFiles: ['tests/setup.ts'],
		testTimeout: 30_000,
		hookTimeout: 60_000
	}
});
