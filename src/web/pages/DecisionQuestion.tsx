import type { DecisionQueueItem } from '../data/types';
import { useFormat, useT } from '../i18n';
import { cx } from '../lib/cx';

/** Une déclaration ou une raison recopiée, séparée des faits de l’historique. Le titre peut poser une ancienne question. */
export function DecisionQuestion({ item, featured = false }: { item: DecisionQueueItem; featured?: boolean }) {
  const text = useT().shell.decisionQuestion;
  const format = useFormat();
  const { decision } = item;
  if (!decision) return <p className="wrap-anywhere text-xs text-ink-2">{text.missing}</p>;
  if (decision.source === 'invalid') return <p className="wrap-anywhere text-xs font-semibold text-danger">{text.invalid}</p>;

  // L’âge nomme et date déjà la première Barrière. En cas de relais, identifier celle de la dernière question.
  const dated = decision.source === 'barrier' && decision.id === item.gate?.id && Date.parse(decision.requestedAt) === Date.parse(item.gate.askedAt);
  const choice = decision.source === 'structured' && decision.recommendation;
  return (
    <div className="min-w-0 space-y-1 wrap-anywhere border-s-2 border-accent ps-3 text-xs text-ink-2">
      <p>
        {text[decision.source]}
        {decision.source === 'barrier' && !dated && <span className="font-mono"> {decision.id}</span>}
        {!dated && <> · <time dateTime={decision.requestedAt}>{format.formatInstant(decision.requestedAt)}</time></>}
        {decision.source === 'structured' && <> · {text.options(format.formatCount(decision.optionCount), decision.optionCount)}</>}
      </p>
      <p dir="auto" className={cx('font-semibold whitespace-pre-wrap text-ink', featured
        ? 'text-[clamp(1.125rem,2.23vw,1.4375rem)] leading-tight tracking-[-.035em]'
        : 'text-sm')}>{decision.question}</p>
      {choice && (
        <p className="leading-relaxed">
          {text.recommended} · <bdi className="font-semibold text-ink">{choice.label}</bdi> — <bdi>{choice.reason}</bdi>
        </p>
      )}
    </div>
  );
}
