import { ChevronDown, MessageCircleQuestion } from 'lucide-react';
import { Fragment, useId } from 'react';
import { ticketTitle } from '../data/helpers';
import type { HumanGate } from '../data/types';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { ageIsDate } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { paths } from '../paths';
import { TypeGlyph } from '../ui/IssueBadges';
import { SignalsLink } from './DecisionQueue';
import { SectionTitle } from './Page';
import { type NamedProject, ProjectName } from './ProjectName';

/**
 * « Questions bloquantes » (« Vous attendent » jusqu'à bdesk-3e9.6, titre devenu ambigu sous la File de décisions, qui attend elle aussi l'utilisateur), avec leur
 * compte en Barrières : les Barrières humaines ouvertes (ADR 0010) que rend la réponse des Signaux (`SignalsResponse.humanGates`), celles de tous les Projets suivis
 * sur l'accueil, du seul Projet sur sa page « À regarder ». De la plus ancienne à la plus récente, chacune dit sa raison, son Projet, les tickets qu'elle retient
 * (des liens vers leur panneau, ou vers sa page pour une Epic) et son âge, et mène à son propre panneau. Elle se tient sur la page « À regarder », celle de ce qui attend l'utilisateur
 * maintenant : une Barrière humaine l'attend, lui, tant qu'elle est ouverte. Ce n'est pas un Signal (aucun seuil : elle compte dès qu'elle est posée), ni un
 * ticket À valider (elle ne compte pas dans la Capacité de décision), ni un événement de « Depuis votre dernière visite » (elle dure).
 *
 * Le serveur la tire des tickets que l'analyse de chaque Projet lit déjà pour ses Signaux (`humanGatesOf`) : la page ne lit pas les tickets de chaque Projet pour
 * elle. Sans Barrière humaine ouverte, la section n'est pas là : elle ne dit que ce qui attend. Un Projet illisible n'y apporte rien : la page le dit déjà
 * (`UnreadableProjects`). `projects` : les Projets mesurés de la réponse, nommés (`useProjectNamer`).
 */
export function HumanGates({ gates, projects }: { gates: readonly HumanGate[]; projects: NamedProject[] }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.humanGates;
  const titleId = useId();
  const now = useNow();
  if (gates.length === 0) return null;

  // Conserver les questions les plus anciennes visibles. Les listes longues restent à portée de clavier.
  const rest = gates.slice(3);
  const row = (gate: HumanGate) => (
    <li key={`${gate.project}/${gate.id}`} data-human-gate={gate.id} className="flex min-w-0 items-start gap-3 px-4 py-3 sm:px-5">
      <MessageCircleQuestion aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-(--violet)" />
      <div className="flex min-w-0 flex-col gap-1">
        <GateRow gate={gate} projects={projects} now={now} />
      </div>
    </li>
  );
  return (
    <section aria-labelledby={titleId} data-human-gates="" className="flex flex-col gap-3">
      <div>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <SectionTitle id={titleId}>{text.title}</SectionTitle>
          <span className="tnum rounded-md bg-(--lavender) px-2 py-0.5 text-xs font-semibold text-(--violet)">{text.count(format.formatCount(gates.length), gates.length)}</span>
        </div>
        <p className="mt-1 wrap-anywhere text-ui text-ink-2">{text.description}</p>
      </div>
      <div className="rounded-2xl border border-line bg-panel shadow-panel">
        <ul className="divide-y divide-line">{gates.slice(0, 3).map(row)}</ul>
        {rest.length > 0 && (
          <details className="group border-t border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-ui font-medium text-accent hover:underline sm:px-5">
              {text.more(format.formatCount(rest.length), rest.length)}
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
            </summary>
            <ul className="divide-y divide-line border-t border-line">{rest.map(row)}</ul>
          </details>
        )}
      </div>
    </section>
  );
}

/** Une Barrière humaine : sa raison et le lien qui l'ouvre, puis son Projet, les tickets qu'elle retient et son âge à `now`. */
function GateRow({ gate, projects, now }: { gate: HumanGate; projects: NamedProject[]; now: number }) {
  const { language, t } = useLanguage();
  const format = useFormat();
  const text = t.shell.humanGates;
  const { project, reason, holds } = gate;
  return (
    <>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className={cx('wrap-anywhere', reason ? 'font-medium text-ink' : 'text-ink-2')}>{reason ?? text.noReason}</span>
        <SignalsLink to={paths.issue(project, gate.id)} className="wrap-anywhere font-mono text-xs text-ink-3 hover:text-ink hover:underline">
          <span className="sr-only">{text.link}</span> {gate.id}
        </SignalsLink>
      </p>
      <p className="wrap-anywhere text-xs text-ink-2">
        <ProjectName id={project} projects={projects} /> ·{' '}
        {holds.length === 0 ? (
          text.holdsNothing
        ) : (
          <>
            {text.holds}{' '}
            {holds.map((held, index) => (
              <Fragment key={held.id}>
                {index > 0 ? ', ' : null}
                <SignalsLink to={held.epic ? paths.epics(project, held.id) : paths.issue(project, held.id)} className="text-ink hover:underline">
                  {held.epic ? (
                    <>
                      <TypeGlyph type="epic" size={12} className="inline align-[-0.125em]" />
                      <span className="sr-only">{text.epic}</span>{' '}
                    </>
                  ) : null}
                  {ticketTitle(held, language)}
                </SignalsLink>{' '}
                <span className="font-mono text-ink-3">{held.id}</span>
              </Fragment>
            ))}
          </>
        )}{' '}
        ·{' '}
        <time dateTime={gate.createdAt} title={format.formatDateTime(gate.createdAt)}>
          {text.placed(format.formatAge(gate.createdAt, now), ageIsDate(gate.createdAt, now))}
        </time>
      </p>
    </>
  );
}
