import { categories, type BestOf, type Take } from '../../../demo/best-of.ts';
import { escapeHtml as esc } from './panel.ts';

/**
 * The Demos view: MP3 recordings of the best-of takes (demo/best-of.json), the demo songs first, then the phrases by
 * category, each with the browser's own audio player. Why recordings rather than playing the takes live, as demo/
 * does: they play at once, with no firmware boot and no audio worklet, and leave the instrument above alone.
 * VERIFIED: site.test.ts finds a recording for every take and a take for every recording.
 */
export const demoPath = (take: Take) => `demos/${take.category ? 'patterns' : 'songs'}/${take.id}.mp3`;

const item = (take: Take, meta: string) => `<li class="demo">
  <div class="demo-head"><span class="demo-name">${esc(take.name)}</span><span class="muted">${esc(meta)}</span></div>
  <audio controls preload="none" src="${demoPath(take)}" aria-label="${esc(take.name)}"></audio></li>`;

export function demosMarkup(bestOf: BestOf): string {
  const songs = bestOf.songs.map((take) => item(take, `Demo song ${take.number}`));
  const groups = Object.entries(categories).map(([category, title]) => {
    const takes = bestOf.patterns.filter((take) => take.category === category);
    return takes.length ? `<h3 class="h4">${esc(title)}</h3><ul class="demo-list">${takes.map((take) => item(take, `${take.kind === 'performance' ? 'Performance' : 'Patch'} ${take.number}`)).join('')}</ul>` : '';
  });
  return `<h3 class="h4">Demo songs</h3><ul class="demo-list demo-songs">${songs.join('')}</ul>${groups.join('')}`;
}
