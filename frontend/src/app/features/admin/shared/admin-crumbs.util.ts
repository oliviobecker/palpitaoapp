import { Crumb } from '@shared/components/page-header/page-header';
import { roundLabel } from '@shared/utils/round-name.util';

/**
 * Trail of a page under a round: "Rodadas · Rodada 14.2". While the round has not loaded (or on a
 * page that only knows its id) the second item is the bare word "Rodada", still linking to it.
 */
export function adminRoundCrumbs(
  roundId: string,
  round?: { number: number; part?: number | null } | null,
): readonly Crumb[] {
  return [
    { label: 'nav.rounds', link: '/admin/rounds' },
    {
      label: 'dashboard.round',
      suffix: round ? roundLabel(round.number, round.part) : undefined,
      link: ['/admin/rounds', roundId],
    },
  ];
}
