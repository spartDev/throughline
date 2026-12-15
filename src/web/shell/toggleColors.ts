/**
 * Les couleurs d'un bouton des sélecteurs à bascule (`ThemeToggle`, `LanguageToggle`) : le choix fait porte la marque sur la barre latérale (`side`), le
 * panneau ailleurs. Couleurs exclusives : quand deux classes d'un bouton posent la même couleur, c'est la feuille compilée qui choisit, pas l'ordre écrit
 * ici. Tailwind range `.text-mark-ink` avant `.text-side-ink-3` : le choix fait, en encre claire sur le jaune, tombait à 1,3:1 (bdesk-ewr.1, bdesk-9tc).
 */
export function toggleButtonColors(active: boolean, side: boolean): string {
  if (active) return side ? 'bg-mark text-mark-ink' : 'bg-panel text-ink shadow-[0_0_0_1px_var(--line)]';
  return side ? 'text-side-ink-3 hover:text-side-ink' : 'text-ink-3 hover:text-ink';
}
