import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import type { MetricsResponse } from '../../shared/api';
import { LanguageProvider } from '../i18n';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { Overview } from './Explorer';
import { agentChainFixture, emptyMetricsFixture, metricsFixture, plain, shownText, spokenText } from './testing';

function overview(topic: ComponentProps<typeof Overview>['topic'], data: MetricsResponse) {
  render(
    <LanguageProvider switchEnabled>
      <Overview topic={topic} data={data} withTabs={data.handoff.length > 0} choose={() => undefined} action={null} />
    </LanguageProvider>,
  );
  return screen.getByRole('region');
}

function reading(label: string) {
  const value = screen.getByText(label).closest('summary')!.querySelector('strong')!;
  return { shown: plain(shownText(value)), spoken: plain(spokenText(value)) };
}

describe('les chiffres de la synthèse', () => {
  it('compte les tickets visibles du Kanban, même si toutes les arrivées sont en pause', () => {
    const data = emptyMetricsFixture();
    data.tiles.arrivals.total = 3;
    const flow = overview('flow', data);

    expect(screen.getByRole('heading', { name: 'Combien de tickets restent à terminer sur le Kanban ?' })).toBeTruthy();
    expect(screen.getByText(/tickets non terminés visibles sur le Kanban/).previousElementSibling?.textContent).toBe('0');
    expect(plain(shownText(flow))).toContain('3 Arrivées');
    expect(plain(spokenText(flow))).toContain('Les tickets en pause sont exclus du relevé.');
  });

  it('inclut les colonnes de relais et exclut Terminé, même sur un seul jour', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const data = emptyMetricsFixture({ handoff: ['in_review'] });
    data.cfd = [{ ...data.cfd[0]!, inReview: 1, done: 10 }];
    const flow = overview('flow', data);

    expect(screen.getByText(/unfinished ticket visible on the Kanban board/).previousElementSibling?.textContent).toBe('1');
    expect(plain(spokenText(flow))).toContain('The count excludes paused tickets.');
  });

  it.each([
    [0.999999, '> 99,9 %', 'plus de 99,9 %'],
    [0.999, '99,9 %', '99,9 %'],
    [1, '100 %', '100 %'],
    [0, '0 %', '0 %'],
    [null, '—', '—'],
  ] as const)('écrit et lit l’efficacité du flux pour un ratio de %s', (ratio, shown, spoken) => {
    const data = metricsFixture();
    data.health.efficiency.ratio = ratio;
    overview('flow', data);
    expect(reading('Efficacité du flux')).toEqual({ shown, spoken });
  });

  it('lit aussi la borne de l’efficacité en anglais dans l’index', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const data = metricsFixture();
    data.health.efficiency.ratio = 0.999999;
    overview('all', data);
    expect(reading('Flow efficiency')).toEqual({ shown: '> 99.9%', spoken: 'more than 99.9%' });
  });

  it.each([
    [0, 'Aucune', 'Aucune'],
    [3_500, '< 1 min', 'moins d’une minute'],
  ] as const)('distingue une relecture absente d’une relecture brève (%i ms)', (ms, shown, spoken) => {
    const data = ms ? agentChainFixture() : emptyMetricsFixture({ handoff: ['in_review'] });
    data.cycleTimeBreakdown.review = ms;
    overview('review', data);
    expect(reading('Relecture')).toEqual({ shown, spoken });
  });

  it('ne suggère aucune durée d’attente quand le cycle ne comporte pas d’attente humaine', () => {
    const attention = overview('attention', metricsFixture({ handoff: ['awaiting_human'] }));
    expect(plain(shownText(attention))).toContain('Cycle Time · 31 j');
    expect(plain(shownText(attention))).not.toContain('< 1 min');
    expect(spokenText(attention)).not.toContain('moins d’une minute');
  });

  it('conserve une attente humaine brève à l’écran et à la lecture', () => {
    const data = agentChainFixture();
    data.cycleTimeBreakdown.humanWait = 3_500;
    data.cycleTimeBreakdown.humanWaits.share = 3_500 / data.cycleTimeBreakdown.total;
    const attention = overview('attention', data);
    expect(plain(shownText(attention))).toContain('< 1 min / 31 j');
    expect(plain(spokenText(attention))).toContain('moins d’une minute / 31 j');
  });
});
