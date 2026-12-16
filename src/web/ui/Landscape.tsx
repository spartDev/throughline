import { memo, useId } from 'react';
import './landscape.css';

/**
 * Les cinq rangées de sapins du lac sont réparties une seule fois, avec la même graine pour chaque vue.
 * On réemploie leur silhouette à plusieurs échelles, sans générer de nouveaux arbres à chaque rendu.
 */
function grove() {
  let seed = 2431;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function line(start: number, end: number, step: number, shore: (x: number) => number, height: (x: number) => number) {
    const transforms: string[] = [];
    for (let x = start; x < end; x += step * (.6 + random())) {
      const h = height(x) * (.32 + .75 * random());
      const w = h * (.65 + random() * .29);
      transforms.push(`translate(${x.toFixed(2)} ${(shore(x) - h * .8).toFixed(2)}) scale(${(w / 52).toFixed(4)} ${(h / 52).toFixed(4)})`);
    }
    return transforms;
  }
  return {
    distant: line(524, 727, 2, x => 115 - (x - 524) * .23, x => 7 + (x - 524) * .055),
    woods: [
      ...line(136, 310, 2.8, x => 101 + (x - 136) * .17, x => 12 + (310 - x) * .085),
      ...line(557, 727, 3.7, x => 121 - (x - 557) * .29, x => 12 + (x - 557) * .2),
    ],
    forest: [
      ...line(588, 727, 5.2, x => 144 - (x - 588) * .33, x => 22 + (x - 588) * .59),
      ...line(192, 313, 4.8, x => 133 + (x - 192) * .17, x => 9 + (313 - x) * .28),
    ],
  };
}

const layers = grove();

/** Le paysage se fond dans le ciel de son parent. Chaque instance garde ses propres références SVG. */
export const Landscape = memo(function Landscape() {
  const id = useId();
  const trees = (layer: string[]) => layer.map((transform) => <use key={transform} href={`#${id}tree`} transform={transform} />);
  return (
    <svg aria-hidden="true" focusable="false" className="landscape" viewBox="0 0 720 176" preserveAspectRatio="xMaxYMid slice">
      <defs>
        <linearGradient id={id + 'dawn'} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--sky)" /><stop offset=".54" stopColor="var(--mist2)" /><stop offset=".95" stopColor="var(--mist)" />
        </linearGradient>
        <linearGradient id={id + 'lake'} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--mist2)" /><stop offset="1" stopColor="var(--lake)" /></linearGradient>
        <linearGradient id={id + 'west'}><stop stopColor="var(--sky)" /><stop offset=".38" stopColor="var(--sky)" stopOpacity="0" /></linearGradient>
        <linearGradient id={id + 'orb'} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--sun)" /><stop offset="1" stopColor="var(--mist2)" /></linearGradient>
        <filter id={id + 'paper'}><feTurbulence type="fractalNoise" baseFrequency=".52" numOctaves="3" stitchTiles="stitch" /></filter>
        <path id={id + 'tree'} d="M0 0 -1.5 6 -1 6 -3.9 12 -2 11 -5.3 17 -3.8 16 -7.4 24 -4 22 -9.2 31 -5.8 29 -11 38 -7 36 -13 46 -1.2 43 -1.1 52 1.2 52 1.4 43 12 45 7 37 10 38 5.7 28 9 30 4 21 7.7 23 3.1 15 5.7 17 2.4 11 3.5 11 1.1 5 1.8 6Z" />
        <path id={id + 'flock'} d="M0 0Q5 -1 8 3Q10 -2 16 -3Q11 -1 8 5Q6 2 0 0" />
      </defs>
      <path d="M0 0H720V176H0Z" fill={`url(#${id}dawn)`} />
      <circle cx="491" cy="73" r="48" fill={`url(#${id}orb)`} />
      <g fill="var(--light)" opacity=".5">
        <path d="M155 63Q198 60 239 62Q282 57 319 61L392 64Z" />
        <path d="M498 43Q531 42 550 39Q572 38 579 41L667 44Z" />
        <path d="M366 83L487 79L526 81L523 82Z" />
      </g>
      <path fill="var(--earth)" opacity=".7" d="M0 101L75 82 136 94 175 79 226 91 250 78 266 79 289 71 311 75 327 70 339 68 368 82 379 81 391 85 420 79 435 85 478 94 498 84 528 88 553 68 569 72 605 51 624 57 643 44 676 56 720 42V136H0Z" />
      <path fill="var(--fog)" d="M162 94L231 84 255 88 276 81 316 78 351 93 367 90 416 102 458 91 503 105 530 93 556 92 578 83 609 87 653 67 720 57V138H162Z" />
      <path fill="var(--hill)" d="M0 53Q40 58 75 72T171 85Q206 81 230 90Q256 93 270 92Q310 95 338 107L401 117L420 120H0Z" />
      <path fill="var(--hill)" opacity=".9" d="M368 120Q398 114 443 105Q469 100 515 98Q553 94 592 79L620 77L646 64L681 57L720 52V129Z" />
      <path fill={`url(#${id}lake)`} d="M0 116H720V176H0Z" />
      <path fill="var(--edge)" d="M0 72Q45 58 131 85T285 108Q318 114 376 118L420 120L298 124H0Z" />
      <g fill="var(--edge)">{trees(layers.distant)}</g>
      <path fill="var(--edge)" d="M720 67L655 81L596 91L582 94L561 104L524 111L488 115L463 119L574 121L720 126Z" />
      <g stroke="var(--light)" strokeLinecap="round" fill="none" opacity=".85">
        <path d="M416 120h71m-82 5h41m8 0h74m-41 3h31m-74 2h42m16 1h27m-113 4h24m16 1h53m-161 2h38m68 3h35m-99 4h16m22 1h76m-105 5h60m-5 6h54m-91 4h36m-9 5h60m-81 5h26" strokeWidth="1.1" />
        <path d="M481 122h26m-37 6h26m-13 5h28m-33 5h17m-22 4h29m-23 5h33m-65 8h59m-49 8h42m-56 7h32" strokeWidth="2" />
      </g>
      <path fill="var(--pine)" d="M0 98L97 85L172 99Q235 109 267 121L296 124L312 129L365 133L391 137L281 140H0Z" />
      <g fill="var(--pine)">{trees(layers.woods)}</g>
      <path fill="var(--pine)" d="M720 70Q665 81 620 99L590 112L551 119L522 124L541 126L572 126L605 132L720 131Z" />
      <g fill="var(--near)">{trees(layers.forest)}</g>
      <path fill="var(--near)" d="M720 84L679 112L619 129L598 138L546 149L575 153L628 155L660 162L693 163L720 166Z" />
      <path fill="var(--near)" opacity=".9" d="M0 98L116 115L205 127L226 139L256 141L283 146L357 153L387 164L417 166L437 176H0Z" />
      <g fill="var(--bird)"><use href={`#${id}flock`} transform="translate(372 45) scale(.9) rotate(-9)" /><use href={`#${id}flock`} transform="translate(396 33) scale(.7) rotate(9)" /><use href={`#${id}flock`} transform="translate(414 47) scale(.55)" /></g>
      <g transform="translate(435 145)">
        <path fill="var(--near)" d="M-12 0H13L8 4H-8Z" /><path d="M0 -2V-26" stroke="var(--near)" strokeWidth="1.2" />
        <path fill="var(--light)" d="M-1 -24L-2 -2H-12Q-8 -9 -1 -24" />
        <path fill="var(--rust)" d="M2 -20L11 -3L2 -2Z" />
        <path d="M-13 6H8M-5 9H6M-4 12H2" stroke="var(--edge)" />
      </g>
      <path d="M0 0H720V176H0Z" fill={`url(#${id}west)`} />
      <path d="M0 0H720V176H0Z" filter={`url(#${id}paper)`} opacity=".092" />
    </svg>
  );
});
