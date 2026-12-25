/** Eine Zeile oder Gruppe kommt oder geht, der Rest rückt auf: für `transition:slide`, überall gleich. */
import { cubicOut } from 'svelte/easing';
import { ruhig } from './lauf';

export const gleiten = () => ({ duration: ruhig() ? 0 : 280, easing: cubicOut });
