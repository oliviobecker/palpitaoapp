/** Sections of the admin round page, in strip order. `summary` is the bare URL (no `?tab=`). */
export const ROUND_TABS = ['summary', 'matches', 'predictions', 'messages'] as const;

export type RoundTab = (typeof ROUND_TABS)[number];

/** i18n key of each tab's label. */
export const ROUND_TAB_LABELS: Record<RoundTab, string> = {
  summary: 'roundDetail.tabSummary',
  matches: 'roundDetail.games',
  predictions: 'roundDetail.tabPredictions',
  messages: 'roundDetail.tabMessages',
};

/** The tab a `?tab=` value selects; anything unknown or missing is the summary. */
export function parseRoundTab(value: string | null | undefined): RoundTab {
  return (ROUND_TABS as readonly string[]).includes(value ?? '') ? (value as RoundTab) : 'summary';
}

/** The `?tab=` value that selects a tab: none for the summary, so its URL stays bare. */
export function roundTabParam(tab: RoundTab): RoundTab | null {
  return tab === 'summary' ? null : tab;
}
