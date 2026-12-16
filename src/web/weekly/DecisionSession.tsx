import type { QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { projectOrigin } from '../../shared/project-origin';
import { queryKeys } from '../data/hooks';
import type { ProjectLearningResponse, ProjectsResponse } from '../data/types';
import type { ContributionView } from '../evening/contributions';

export interface Scope {
  id: string;
  listedOrigin: string;
  learningOrigin?: string;
  origin?: string;
  monday: string;
  zone: string;
}

/** Un geste peut précéder le rendu d'un changement de Projet ou d'Epic. Relire le cache, sans requête. */
export function currentLearning(client: QueryClient, { id, origin }: Scope) {
  const project = client.getQueryData<ProjectsResponse>(queryKeys.projects)?.projects.find((item) => item.id === id);
  if (!origin || project?.status !== 'ok' || projectOrigin(project) !== origin) return;
  const learning = client.getQueryData<ProjectLearningResponse>(queryKeys.projectLearning(id));
  return learning?.projectOrigin === origin ? learning : undefined;
}

interface Review {
  scope: Scope;
  items: ContributionView[];
}

interface Session {
  open: boolean;
  show: (editor?: ReactElement) => void;
  review?: Review;
  publish: (review?: Review) => void;
}

const Context = createContext<Session | null>(null);
export const useDecisionSession = () => useContext(Context)!;

/** Le formulaire et sa garde de navigation survivent à une disparition du Projet, jamais à un changement de page. */
export function DecisionSession({ children }: { children: ReactNode }) {
  const { key } = useLocation();
  const [editor, show] = useState<ReactElement>();
  const [review, publish] = useState<Review>();
  useLayoutEffect(() => { show(undefined); }, [key]);

  return (
    <Context.Provider value={{ open: !!editor, show, review, publish }}>
      {children}
      {editor}
    </Context.Provider>
  );
}
