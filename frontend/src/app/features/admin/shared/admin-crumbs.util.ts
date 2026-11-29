import { Crumb } from '@shared/components/page-header/page-header';
import { roundLabel } from '@shared/utils/round-name.util';

/**
 * Trail of a page under a round: "Rodadas · Rodada 14.2". While the round has not loaded (or on a
 * page that only knows its id) the second item is the bare word "Rodada", still linking to it.
 * `tab` sends the round link back to the tab the page was opened from (none = the summary).
 */
export function adminRoundCrumbs(
  roundId: string,
  round?: { number: number; part?: number | null } | null,
  tab?: 'matches' | 'predictions' | 'messages',
): readonly Crumb[] {
  return [
    { label: 'nav.rounds', link: '/admin/rounds' },
    {
      label: 'dashboard.round',
      suffix: round ? roundLabel(round.number, round.part) : undefined,
      link: ['/admin/rounds', roundId],
      ...(tab ? { queryParams: { tab } } : {}),
    },
  ];
}
