<script lang="ts">
	/**
	 * Der kleine Kringel am Ende einer Zeile, solange sie auf den Server wartet,
	 * wie bei einem WLAN in den iOS-Einstellungen. Er kommt erst, wenn es
	 * dauert: Bei schneller Verbindung blitzte er sonst nur auf.
	 */
</script>

<svg class="kringel" viewBox="0 0 28 28" aria-hidden="true">
	{#each { length: 12 } as _, i (i)}
		<rect x="12.75" y="2.5" width="2.5" height="7" rx="1.25" transform="rotate({i * 30} 14 14)" opacity={0.25 + (i / 12) * 0.75} />
	{/each}
</svg>

<style>
	.kringel {
		flex: none;
		width: 20px;
		height: 20px;
		fill: var(--text-zweit);
		animation:
			kommt 0.2s 0.3s ease both,
			drehen 0.9s steps(12) infinite;
	}

	@keyframes kommt {
		from {
			opacity: 0;
		}
	}

	@keyframes drehen {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.kringel {
			animation-duration: 0.2s, 2.4s;
		}
	}
</style>
