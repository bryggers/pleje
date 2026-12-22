/** In die Zwischenablage, mit einem kurzen „Kopiert“. Ohne Zwischenablage (http) bleibt der Text zum Markieren stehen. */
export function kopierer() {
	let gerade = $state<string | null>(null);
	return {
		get gerade() {
			return gerade;
		},
		async kopieren(text: string, was = 'text') {
			try {
				await navigator.clipboard.writeText(text);
				gerade = was;
				setTimeout(() => (gerade = null), 2000);
			} catch {
				gerade = null;
			}
		}
	};
}
