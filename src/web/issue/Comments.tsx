import type { IssueComment } from '../data/types';
import { useFormat, useT } from '../i18n';
import { Markdown } from '../markdown/Markdown';
import { Section } from './Section';

/** Les commentaires du ticket, du plus ancien au plus récent (l'ordre du serveur), leur texte en Markdown. */
export function Comments({ comments }: { comments: IssueComment[] }) {
  const t = useT();
  const format = useFormat();
  if (comments.length === 0) return null;
  return (
    <Section
      title={
        <>
          {t.kanban.texts.comments} <span className="tnum ml-1 inline-block min-w-5 rounded-[7px] bg-accent-soft px-1.5 text-center text-xs leading-5 font-semibold text-accent">{format.formatCount(comments.length)}</span>
        </>
      }
    >
      <div className="flex flex-col gap-2.5">
        {comments.map((comment, index) => (
          <article key={index} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3 sm:p-4">
            <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className="min-w-0 wrap-anywhere font-semibold text-ink">{comment.author}</span>
              <time dateTime={comment.createdAt} className="tnum text-xs text-ink-3">
                {format.formatInstant(comment.createdAt)}
              </time>
            </header>
            <Markdown source={comment.text} />
          </article>
        ))}
      </div>
    </Section>
  );
}
