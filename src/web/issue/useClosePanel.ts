import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { kanban } from '../i18n/catalog/kanban';
import type { Language } from '../i18n/language';
import { useLanguage } from '../i18n';
import { parsePath, paths } from '../paths';
import { panelSession, useVisits } from './HistoryTrail';

/** Où mène la fermeture : le kanban, la Vue globale, « À regarder », les Epics, les Métriques ou la page précédente. */
type Destination = keyof (typeof kanban)['fr']['panel']['back'];

/**
 * Où ramène la fermeture, d'après la page d'origine (`origin`, son chemin). Hors d'un Projet, deux pages : l'accueil, qui est « À regarder » tous Projets confondus,
 * et la Vue globale. Dans le Projet du ticket, la section qu'on quittait ; une page d'un autre Projet, ou que l'application ne connaît pas, est « la page précédente ».
 */
function destinationOf(origin: string | null, projectId: string): Destination {
  if (origin === null) return 'kanban';
  const { projectId: from, section } = parsePath(origin);
  if (from === undefined) return origin === paths.home() ? 'signals' : origin === paths.global() ? 'overview' : 'previous';
  if (from !== projectId) return 'previous';
  return section === 'kanban' || section === 'signals' || section === 'epics' || section === 'metrics' ? section : 'previous';
}

/** Le bouton de retour, dans `language` : « Retour au kanban », « Back to analytics ». */
const backLabel = (destination: Destination, language: Language): string => kanban[language].panel.back[destination];

/**
 * La fermeture du panneau d'un ticket. Le panneau est une couche posée sur la page d'où l'on vient (le plus souvent le
 * tableau) : on le ferme en revenant à cette page, d'autant d'entrées en arrière qu'il en a empilé (`panelSession`), exactement
 * comme « Retour » du navigateur répété jusqu'à lui, et l'historique ne s'allonge pas. Cela vaut quel que soit le chemin pris :
 * une carte, un lien du panneau, la palette ⌘K ou un lien des Métriques ouvrent chacun une entrée de plus ou en remplacent une.
 *
 * Sans page d'origine connue (adresse collée, rechargement, entrée oubliée), le panneau n'a rien derrière lui dans
 * l'application : un retour en arrière en sortirait peut-être, il remplace donc son entrée par le kanban du Projet. Ce qui
 * est connu est relu à chaque entrée d'historique, pas figé à l'ouverture.
 *
 * `back` nomme le bouton de retour d'après où il mène (« Retour au kanban », « Retour aux analyses », « Retour à la page précédente »), dans la langue affichée.
 */
export function useClosePanel(projectId: string): { close: () => void; back: string } {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const { key, search } = useLocation();
  const { depth, origin } = panelSession(useVisits(), key);
  const close = useCallback(() => {
    if (origin !== null) void navigate(-depth);
    else void navigate({ pathname: paths.kanban(projectId), search }, { replace: true });
  }, [navigate, projectId, search, origin, depth]);
  return { close, back: backLabel(destinationOf(origin, projectId), language) };
}
