import { useT } from '../i18n';

/**
 * L'Outcome visé d'une Epic (ADR 0009), sous l'intertitre que lui donnent sa page (`EpicView`) et son panneau : la phrase, lignes comprises, ou, faute d'Outcome
 * visé, qu'il n'est pas écrit et où il s'écrit. Rien ne dit s'il est atteint : cela se mesure hors de l'historique des Projets.
 */
export function TargetOutcomeText({ outcome }: { outcome: string | undefined }) {
  const words = useT().epics.targetOutcome;
  if (outcome === undefined) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-ink-2">{words.none}</p>
        <p className="text-xs text-ink-3">{words.noneHint}</p>
      </div>
    );
  }
  return <p className="whitespace-pre-line wrap-anywhere text-ink">{outcome}</p>;
}
