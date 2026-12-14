import { useQueries } from '@tanstack/react-query';
import { Fragment, useId } from 'react';
import { Link } from 'react-router';
import { type HumanGate, openHumanGates } from '../data/gates';
import { isReadable, ticketTitle } from '../data/helpers';
import { issuesQuery } from '../data/hooks';
import type { Project } from '../data/types';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { useNow } from '../lib/useNow';
import { paths } from '../paths';
import { SectionTitle } from './Page';
import { type NamedProject, ProjectName, useProjectNamer } from './ProjectName';

/**
 * « Vous attendent » : les Barrières humaines ouvertes (ADR 0010) de `projects`, tous les Projets suivis sur l'accueil, le seul Projet sur sa page « À regarder ».
 * De la plus ancienne à la plus récente, chacune dit sa raison, son Projet, les tickets qu'elle retient (des liens vers leur panneau) et son âge, et mène à son propre
 * panneau. Elle se tient sur la page « À regarder », celle de ce qui attend l'utilisateur maintenant : une Barrière humaine l'attend, lui, tant qu'elle est ouverte. Ce
 * n'est pas un Signal (aucun seuil : elle compte dès qu'elle est posée), ni un ticket À valider (elle ne compte pas dans la Capacité de décision), ni un événement de
 * « Depuis votre dernière visite » (elle dure).
 *
 * Elle se lit dans les tickets de chaque Projet lisible, la requête du tableau, que la palette lit aussi : rien de plus à demander au serveur. Tant que ces tickets ne
 * sont pas lus, ou qu'aucune Barrière humaine n'est ouverte, la section n'est pas là : elle ne dit que ce qui attend. Un Projet illisible, ou dont les tickets ne se
 * lisent pas, n'y apporte rien : la page le dit déjà (`UnreadableProjects`).
 */
export function HumanGates({ projects }: { projects: readonly Project[] }) {
  const readable = projects.filter(isReadable);
  const results = useQueries({ queries: readable.map((project) => issuesQuery(project.id)) });
  const named = useProjectNamer();
  const { t } = useLanguage();
  const text = t.shell.humanGates;
  const titleId = useId();
  const now = useNow();
  const gates = openHumanGates(readable.map((project, index) => ({ project: project.id, issues: results[index]?.data?.issues ?? [] })));
  if (gates.length === 0) return null;
  const names = readable.map(named);

  return (
    <section aria-labelledby={titleId} data-human-gates="" className="flex flex-col gap-3">
      <div>
        <SectionTitle id={titleId}>{text.title}</SectionTitle>
        <p className="mt-1 wrap-anywhere text-ink-2">{text.description}</p>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-panel">
        {gates.map((gate) => (
          <li key={`${gate.project}/${gate.gate.id}`} data-human-gate={gate.gate.id} className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
            <GateRow gate={gate} projects={names} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Une Barrière humaine : sa raison et le lien qui l'ouvre, puis son Projet, les tickets qu'elle retient et son âge à `now`. */
function GateRow({ gate: { project, gate, holds }, projects, now }: { gate: HumanGate; projects: NamedProject[]; now: number }) {
  const { language, t } = useLanguage();
  const format = useFormat();
  const text = t.shell.humanGates;
  const { reason } = gate.gate;
  return (
    <>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className={cx('wrap-anywhere', reason ? 'font-medium text-ink' : 'text-ink-2')}>{reason ?? text.noReason}</span>
        <Link to={paths.issue(project, gate.id)} className="wrap-anywhere font-mono text-xs text-ink-3 hover:text-ink hover:underline">
          <span className="sr-only">{text.link}</span> {gate.id}
        </Link>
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
                <Link to={paths.issue(project, held.id)} className="text-ink hover:underline">
                  {ticketTitle(held, language)}
                </Link>{' '}
                <span className="font-mono text-ink-3">{held.id}</span>
              </Fragment>
            ))}
          </>
        )}{' '}
        ·{' '}
        <time dateTime={gate.createdAt} title={format.formatDateTime(gate.createdAt)}>
          {text.placed(format.formatAge(gate.createdAt, now))}
        </time>
      </p>
    </>
  );
}
