import { type ButtonHTMLAttributes, useCallback, useRef } from 'react';
import { focusElement, focusIsAdrift } from '../lib/focus';

/** Si le bouton qui avait le focus est remplacé, le rendre à son successeur. */
export function useButtonFocus() {
  const restore = useRef(false);
  return useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    if (restore.current && focusIsAdrift()) focusElement(button);
    return () => { restore.current = document.activeElement === button; };
  }, []);
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  intent: 'resolve' | 'reopen' | 'save' | 'separate';
}

/**
 * Un autre onglet peut changer l'action pendant l'appui. La clé remplace alors la cible du clic.
 * Au clavier, le nouveau bouton récupère le focus et peut recevoir le relâchement d'Espace seul.
 */
export function ActionButton({ intent, ...props }: Props) {
  const ref = useButtonFocus();
  const pressed = useRef<HTMLButtonElement | null>(null);
  return (
    <button {...props} type="button" key={intent} ref={ref}
      onKeyDown={(event) => {
        if (event.key === ' ' && !event.repeat) pressed.current = event.currentTarget;
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
      onKeyUp={(event) => {
        if (event.key !== ' ') return;
        if (pressed.current !== event.currentTarget) event.preventDefault();
        pressed.current = null;
      }}
    />
  );
}
