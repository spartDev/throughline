/**
 * La disposition du tableau selon son nombre de colonnes : cinq pour tout Projet, jusqu'à huit avec les colonnes des Statuts de relais (`boardColumns`).
 * Les colonnes passent côte à côte dès que le panneau (le conteneur `@container/board` de `Board`) leur donne à chacune sa largeur, écart compris ; en
 * deçà, une colonne à la fois, avec le sélecteur de colonne, comme sur mobile. Tailwind ne lit que des classes écrites en entier : chaque seuil a les
 * siennes, ici, et nulle part ailleurs (`Board`, `Column`, `ColumnSelector`, `Card`).
 *
 * Cinq colonnes : 12 rem chacune (seuil de 60 rem). Six à huit colonnes : 8,75 rem chacune, écart compris. À la taille de police
 * par défaut, il reste au moins 133 px par colonne après les écarts de 8 px, même à huit colonnes. Le panneau peut utiliser toute la
 * largeur du bureau : le sélecteur de Projet se trouve désormais en tête de page.
 *
 * De six à huit, chaque colonne est une sous-grille avec l’en-tête sur la première rangée et la liste sur la seconde. Les titres, compteurs
 * et réglages peuvent revenir à la ligne tout en gardant les premières cartes alignées. Le conteneur nommé `column` est le corps de la
 * colonne, puisqu’un conteneur ne peut pas lui-même être une sous-grille. Il permet d’alléger uniquement les cartes qui en ont besoin.
 *
 * La rangée mobile de plus de cinq boutons défile sur elle-même. Son remplissage de 4 px laisse la place à l’anneau de focus.
 * Les dimensions, les seuils et les deux langues sont vérifiés dans layout.test.ts.
 */
export interface BoardLayout {
  /** Le conteneur des colonnes : une piste de grille par colonne, toutes côte à côte. */
  grid: string;
  /** Une colonne : affichée côte à côte avec les autres, même quand ce n'est pas celle du sélecteur ; de six à huit, une sous-grille de deux rangées. */
  column: string;
  /**
   * Ce qui suit l'en-tête d'une colonne (la liste, la note de Terminé) : de six à huit colonnes, réuni dans un bloc de ces classes, la seconde rangée
   * de la sous-grille, et le conteneur (`column`) dont la carte lit la largeur ; à cinq, `null` : laissé tel quel, le DOM d'avant.
   */
  body: string | null;
  /** L'en-tête d'une colonne : collant sous la barre du haut, quand les colonnes sont côte à côte. */
  header: string;
  /** La ligne de l'en-tête (pictogramme, libellé, compte) : dans une colonne étroite, une ligne de texte qui passe à la ligne entre deux mots. */
  headerRow: string;
  /** Le pictogramme de l'en-tête, dans cette ligne de texte. */
  headerIcon: string;
  /** Le libellé de la colonne, dans cette ligne de texte. */
  title: string;
  /** L'en-tête se lit-il comme une phrase dans une colonne étroite ? Des espaces y séparent alors le libellé, le compte et le choix de Terminé. */
  inlineHeader: boolean;
  /** La liste des cartes d'une colonne : plusieurs cartes par ligne quand une seule colonne prend toute la largeur. */
  cards: string;
  /** Une carte d'une colonne (pas du tiroir « En pause »), allégée dans une colonne étroite. */
  card: CardLayout;
  /** Le sélecteur de colonne : masqué quand les colonnes sont côte à côte. */
  selector: string;
  /** Le groupe de boutons du sélecteur. */
  selectorGroup: string;
  /** Un bouton du sélecteur. */
  selectorButton: string;
  /** Le nom d'une colonne dans son bouton. */
  selectorLabel: string;
  /** La rangée de boutons défile-t-elle en elle-même quand elle ne tient pas ? */
  scrolls: boolean;
}

/**
 * Une carte de six à huit colonnes (`Card`) : sa marge de défilement côte à côte, et allégée quand sa colonne est étroite. Rien pour un tableau de
 * cinq colonnes ni pour le tiroir « En pause » : la carte d'avant.
 */
export interface CardLayout {
  /**
   * La marge de défilement permet à une carte remontée au clavier (j, k, h, l) de rester lisible au-delà de la barre du haut et du
   * sélecteur mobile ou de l’en-tête de colonne. Inclure l’anneau de focus dans cette marge.
   */
  item: string;
  /** Son titre : coupé d'un tiret plutôt qu'au milieu d'un mot sans rien dire. */
  title: string;
  /** La rangée de ses pastilles : chacune perd son pictogramme et peut passer à la ligne entre deux mots. */
  badges: string;
  /** Les barres de sa priorité : masquées, le code (« P2 ») reste. */
  priorityGlyph: string;
}

const PLAIN_CARD: CardLayout = { item: '', title: '', badges: '', priorityGlyph: '' };

/** La largeur d'une colonne côte à côte, écart compris, à cinq colonnes : 60 rem pour les cinq, le seuil d'avant les Statuts de relais. */
export const WIDE_REM_PER_COLUMN = 12;

/** La largeur d'une colonne côte à côte, écart compris, de six à huit colonnes : 70 rem pour les huit, qui tiennent dans le panneau à 1 440 px. */
export const NARROW_REM_PER_COLUMN = 8.75;

/** Le contenu d'une colonne (le conteneur `column`, `body`) en deçà duquel sa carte s'allège : 9,5 rem, 152 px. */
export const NARROW_COLUMN_REM = 9.5;

/**
 * La carte d'une colonne de moins de 9,5 rem (`NARROW_COLUMN_REM`), de six à huit colonnes, à toute largeur du tableau. Sa marge de défilement
 * (`item`) dépend du seuil de chaque disposition : voir `LAYOUTS`.
 */
const NARROW_CARD: Omit<CardLayout, 'item'> = {
  title: '@max-[9.5rem]/column:hyphens-auto',
  badges: '@max-[9.5rem]/column:[&>span]:shrink @max-[9.5rem]/column:[&>span>svg]:hidden',
  priorityGlyph: '@max-[9.5rem]/column:hidden',
};

/** La rangée qui défile du sélecteur de plus de cinq colonnes : chaque bouton a la largeur de son nom, et la rangée s'étire quand elle tient. */
const SCROLLING_SELECTOR = {
  selectorGroup: 'relative flex gap-0.5 overflow-x-auto rounded-xl border border-line bg-well p-1',
  selectorButton: 'flex shrink-0 grow basis-auto flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1.5 text-micro font-medium transition-colors',
  selectorLabel: 'whitespace-nowrap',
  scrolls: true,
} as const;

/** Les classes de chaque disposition, écrites en entier pour que Tailwind les lise. */
const LAYOUTS: Readonly<Record<5 | 6 | 7 | 8, BoardLayout>> = {
  // Cinq colonnes sans Statuts de relais.
  5: {
    grid: '@min-[60rem]:grid @min-[60rem]:grid-cols-5',
    column: '@min-[60rem]:flex',
    body: null,
    header: '@min-[60rem]:sticky @min-[60rem]:top-(--topbar-height)',
    headerRow: '',
    headerIcon: '',
    title: '',
    inlineHeader: false,
    cards: '@min-[36rem]:grid-cols-2 @min-[60rem]:grid-cols-1',
    card: PLAIN_CARD,
    selector: '@min-[60rem]:hidden',
    selectorGroup: 'grid grid-cols-5 gap-0.5 rounded-xl border border-line bg-well p-0.5',
    selectorButton: 'flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1.5 text-micro font-medium transition-colors',
    selectorLabel: 'text-center wrap-anywhere',
    scrolls: false,
  },
  // Six à huit : une colonne seule a deux cartes par ligne dès 36 rem, puis une seule quand toutes sont côte à côte ; jamais trois. Côte à côte, pas
  // d'écart entre les deux rangées de la grille : l'en-tête et la liste d'une colonne se touchent, comme avant.
  6: {
    grid: '@min-[52.5rem]:grid @min-[52.5rem]:grid-cols-6 @min-[52.5rem]:gap-y-0',
    column: '@min-[52.5rem]:grid @min-[52.5rem]:data-[shown=true]:grid @min-[52.5rem]:row-span-2 @min-[52.5rem]:grid-rows-subgrid',
    body: '@container/column',
    header: '@min-[52.5rem]/board:sticky @min-[52.5rem]/board:top-(--topbar-height) @min-[52.5rem]/board:px-1.5',
    headerRow: '@min-[52.5rem]/board:block',
    headerIcon: '@min-[52.5rem]/board:inline @min-[52.5rem]/board:mr-1.5',
    title: '@min-[52.5rem]/board:inline',
    inlineHeader: true,
    cards: '@min-[36rem]/board:grid-cols-2 @min-[52.5rem]/board:grid-cols-1 @max-[9.5rem]/column:px-1',
    card: { ...NARROW_CARD, item: '@max-[52.5rem]/board:scroll-mt-20 @max-[9.5rem]/column:px-2' },
    selector: '@min-[52.5rem]:hidden',
    ...SCROLLING_SELECTOR,
  },
  7: {
    grid: '@min-[61.25rem]:grid @min-[61.25rem]:grid-cols-7 @min-[61.25rem]:gap-y-0',
    column: '@min-[61.25rem]:grid @min-[61.25rem]:data-[shown=true]:grid @min-[61.25rem]:row-span-2 @min-[61.25rem]:grid-rows-subgrid',
    body: '@container/column',
    header: '@min-[61.25rem]/board:sticky @min-[61.25rem]/board:top-(--topbar-height) @min-[61.25rem]/board:px-1.5',
    headerRow: '@min-[61.25rem]/board:block',
    headerIcon: '@min-[61.25rem]/board:inline @min-[61.25rem]/board:mr-1.5',
    title: '@min-[61.25rem]/board:inline',
    inlineHeader: true,
    cards: '@min-[36rem]/board:grid-cols-2 @min-[61.25rem]/board:grid-cols-1 @max-[9.5rem]/column:px-1',
    card: { ...NARROW_CARD, item: '@max-[61.25rem]/board:scroll-mt-20 @max-[9.5rem]/column:px-2' },
    selector: '@min-[61.25rem]:hidden',
    ...SCROLLING_SELECTOR,
  },
  8: {
    grid: '@min-[70rem]:grid @min-[70rem]:grid-cols-8 @min-[70rem]:gap-y-0',
    column: '@min-[70rem]:grid @min-[70rem]:data-[shown=true]:grid @min-[70rem]:row-span-2 @min-[70rem]:grid-rows-subgrid',
    body: '@container/column',
    header: '@min-[70rem]/board:sticky @min-[70rem]/board:top-(--topbar-height) @min-[70rem]/board:px-1.5',
    headerRow: '@min-[70rem]/board:block',
    headerIcon: '@min-[70rem]/board:inline @min-[70rem]/board:mr-1.5',
    title: '@min-[70rem]/board:inline',
    inlineHeader: true,
    cards: '@min-[36rem]/board:grid-cols-2 @min-[70rem]/board:grid-cols-1 @max-[9.5rem]/column:px-1',
    card: { ...NARROW_CARD, item: '@max-[70rem]/board:scroll-mt-20 @max-[9.5rem]/column:px-2' },
    selector: '@min-[70rem]:hidden',
    ...SCROLLING_SELECTOR,
  },
};

/** La disposition d'un tableau de `count` colonnes : de cinq (tout Projet) à huit (les trois Statuts de relais). */
export function boardLayout(count: number): BoardLayout {
  const clamped = Math.min(8, Math.max(5, Math.round(count))) as 5 | 6 | 7 | 8;
  return LAYOUTS[clamped];
}
