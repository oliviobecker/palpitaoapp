import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LanguageService } from '@core/i18n/language.service';
import { FixtureCandidate } from '@core/models';
import { Competition } from '@core/models/enums';
import { Icon } from '@shared/components/icon/icon';
import { localIsoDate } from '@shared/utils/fixture.util';
import { competitionLabel, listInLocale } from '@shared/utils/match.util';
import {
  DayKey,
  DayRange,
  MatchdayBlock,
  PickResult,
  RoundMarkerSource,
  addDays,
  buildMatchdays,
  includeBlock,
  lanesOf,
  laneBlock,
  monthGrid,
  monthOf,
  overlaps,
  periodRounds,
  pickDay,
  roundMarkers,
  shiftMonth,
  suggestedWindows,
  weekdayIndex,
} from './period-calendar.util';

/** One lane segment of a day cell. */
interface LaneCell {
  competition: Competition;
  block: MatchdayBlock | null;
  /** The segment opens here (rounded left edge, label shown). */
  first: boolean;
  /** The segment closes here (rounded right edge). */
  last: boolean;
  faded: boolean;
}

interface DayCell {
  day: DayKey;
  label: number;
  inMonth: boolean;
  past: boolean;
  today: boolean;
  inRange: boolean;
  edge: boolean;
  marks: string[];
  lanes: LaneCell[];
  aria: string;
}

/**
 * The period picker of a pool round: a month whose days carry one lane per competition, each
 * competition round drawn as a block ("PL 16"). A tap snaps the period to the rounds played that
 * day and suggests its end; a second tap moves an edge; suggestions offer whole windows. It only
 * draws what it is given — the parent loads the fixtures of the month it reports.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-period-calendar',
  imports: [TranslatePipe, Icon],
  templateUrl: './period-calendar.html',
})
export class PeriodCalendar {
  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The fixtures of (at least) the visible weeks. */
  readonly fixtures = input<readonly FixtureCandidate[]>([]);
  readonly start = input('');
  readonly end = input('');
  /** Rounds of the pool already created, marked on their days. */
  readonly rounds = input<readonly RoundMarkerSource[]>([]);
  readonly loading = input(false);

  readonly rangeChange = output<DayRange>();
  /** The days the month view shows, whenever the month changes (and once at start). */
  readonly visibleChange = output<DayRange>();

  protected readonly today = localIsoDate(new Date());
  protected readonly month = linkedSignal(() => monthOf(this.start() || this.today));
  /** False between the first tap (start + suggested end) and the second. */
  private readonly complete = signal(true);
  protected readonly lastPick = signal<PickResult | null>(null);

  protected readonly blocks = computed(() => buildMatchdays(this.fixtures()));
  protected readonly lanes = computed(() => lanesOf(this.blocks()));
  private readonly marks = computed(() => roundMarkers(this.rounds()));
  protected readonly range = computed<DayRange | null>(() =>
    this.start() && this.end() && this.end() >= this.start()
      ? { start: this.start(), end: this.end() }
      : null,
  );

  protected readonly weekdays = computed(() => {
    const fmt = new Intl.DateTimeFormat(this.language.current(), { weekday: 'short' });
    // 2024-01-01 was a Monday.
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)));
  });

  protected readonly monthTitle = computed(() => {
    const [y, m] = this.month().split('-').map(Number);
    const title = new Intl.DateTimeFormat(this.language.current(), {
      month: 'long',
      year: 'numeric',
    }).format(new Date(y, m - 1, 1));
    // "dezembro de 2026" → "Dezembro de 2026" (only the first letter: not "De").
    return title.charAt(0).toUpperCase() + title.slice(1);
  });

  protected readonly weeks = computed<DayCell[][]>(() => {
    const days = monthGrid(this.month());
    const range = this.range();
    const blocks = this.blocks();
    const lanes = this.lanes();
    const marks = this.marks();
    const cells = days.map((day) => {
      const col = weekdayIndex(day);
      const laneCells = lanes.map<LaneCell>((competition) => {
        const block = laneBlock(blocks, competition, day);
        return {
          competition,
          block,
          first: !!block && (day === block.start || col === 0),
          last: !!block && (day === block.end || col === 6),
          faded: !!block && (block.end < this.today || (!!range && !overlaps(block, range))),
        };
      });
      return {
        day,
        label: Number(day.slice(8)),
        inMonth: monthOf(day) === this.month(),
        past: day < this.today,
        today: day === this.today,
        inRange: !!range && day >= range.start && day <= range.end,
        edge: !!range && (day === range.start || day === range.end),
        marks: marks.get(day) ?? [],
        lanes: laneCells,
        aria: this.dayAria(day, blocks),
      };
    });
    const weeks: DayCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  });

  /** Whole windows from today on (or from the visible month, when it lies ahead). */
  protected readonly suggestions = computed(() => {
    const firstOfMonth = `${this.month()}-01`;
    const from = firstOfMonth > this.today ? addDays(firstOfMonth, -6) : this.today;
    return suggestedWindows(this.blocks(), from, 4).map((w) => ({
      ...w,
      active: this.start() === w.range.start && this.end() === w.range.end,
    }));
  });

  protected readonly summary = computed(() => {
    const range = this.range();
    if (!range) return null;
    const rounds = periodRounds(this.blocks(), range);
    const byCompetition = new Map<Competition, Set<number | null>>();
    for (const r of rounds) {
      const set = byCompetition.get(r.block.competition) ?? new Set<number | null>();
      set.add(r.block.matchday);
      byCompetition.set(r.block.competition, set);
    }
    const mixed = [...byCompetition.entries()]
      .filter(([, set]) => set.size > 1)
      .map(([competition]) => competition);
    return {
      days: daysIn(range),
      games: rounds.reduce((sum, r) => sum + r.within, 0),
      rounds,
      mixed,
    };
  });

  /** The note under the calendar, after a tap. */
  protected readonly note = computed(() => {
    const pick = this.lastPick();
    if (!pick || this.start() !== pick.range.start || this.end() !== pick.range.end) return '';
    const names = this.roundNames(pick.blocks);
    const t = (key: string, params: Record<string, string>) =>
      this.translate.instant(`periodCalendar.${key}`, params);
    if (pick.kind === 'first') {
      if (pick.blocks.length === 0) return t('noteNoGames', { day: this.dayLabel(pick.day) });
      const parts = [];
      if (pick.range.start < pick.day) {
        parts.push(t('noteStartsEarlier', { day: this.dayLabel(pick.range.start), rounds: names }));
      }
      parts.push(t('noteSuggestedEnd', { day: this.dayLabel(pick.range.end) }));
      return parts.join(' ');
    }
    if (pick.kind === 'start') {
      return t('noteStartMoved', { day: this.dayLabel(pick.range.start) });
    }
    return pick.blocks.length && pick.range.end !== pick.day
      ? t('noteEndSnapped', { day: this.dayLabel(pick.range.end), rounds: names })
      : t('noteEndMoved', { day: this.dayLabel(pick.range.end) });
  });

  /** "Use only Thursday 17" — undoes the snap of a first tap. */
  protected readonly canUseOnlyDay = computed(() => {
    const pick = this.lastPick();
    return (
      !!pick &&
      pick.kind === 'first' &&
      this.start() === pick.range.start &&
      this.end() === pick.range.end &&
      (pick.range.start !== pick.day || pick.range.end !== pick.day)
    );
  });

  constructor() {
    effect(() => {
      const days = monthGrid(this.month());
      this.visibleChange.emit({ start: days[0], end: days[days.length - 1] });
    });
  }

  protected tap(day: DayKey): void {
    const pick = pickDay(this.blocks(), { range: this.range(), complete: this.complete() }, day);
    this.complete.set(pick.complete);
    this.lastPick.set(pick);
    if (monthOf(day) !== this.month()) this.month.set(monthOf(day));
    this.rangeChange.emit(pick.range);
  }

  protected useOnlyDay(): void {
    const pick = this.lastPick();
    if (!pick) return;
    this.lastPick.set(null);
    this.complete.set(true);
    this.rangeChange.emit({ start: pick.day, end: pick.day });
  }

  protected chooseWindow(range: DayRange): void {
    this.lastPick.set(null);
    this.complete.set(true);
    this.rangeChange.emit({ ...range });
  }

  protected include(block: MatchdayBlock): void {
    const range = this.range();
    if (!range) return;
    this.lastPick.set(null);
    this.complete.set(true);
    this.rangeChange.emit(includeBlock(range, block));
  }

  protected shift(n: number): void {
    this.month.update((m) => shiftMonth(m, n));
  }

  /** Arrow keys walk the days; the month follows the focus. */
  protected onKey(event: KeyboardEvent, day: DayKey): void {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = addDays(day, step);
    if (monthOf(next) !== this.month() && !monthGrid(this.month()).includes(next)) {
      this.month.set(monthOf(next));
    }
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus(),
    );
  }

  protected short(competition: Competition): string {
    return this.translate.instant(`periodCalendar.short.${competition}`);
  }

  protected blockLabel(b: MatchdayBlock): string {
    if (b.matchday == null) return this.short(b.competition);
    return `${this.short(b.competition)} ${b.matchday}`;
  }

  protected roundName(b: MatchdayBlock): string {
    if (b.matchday == null) return competitionLabel(b.competition);
    const key = b.competition === Competition.FACup ? 'matchday.cup' : 'matchday.league';
    return `${competitionLabel(b.competition)} · ${this.translate.instant(key, { n: b.matchday })}`;
  }

  protected roundNames(blocks: readonly MatchdayBlock[]): string {
    return listInLocale(
      blocks.map((b) => this.roundName(b)),
      this.language.current(),
    );
  }

  protected competitionName(c: Competition): string {
    return competitionLabel(c);
  }

  protected dayLabel(day: DayKey): string {
    const [y, m, d] = day.split('-').map(Number);
    return new Intl.DateTimeFormat(this.language.current(), {
      weekday: 'short',
      day: 'numeric',
      month: monthOf(day) === this.month() ? undefined : 'short',
    }).format(new Date(y, m - 1, d));
  }

  protected rangeLabel(range: DayRange): string {
    return range.start === range.end
      ? this.dayLabel(range.start)
      : `${this.dayLabel(range.start)} – ${this.dayLabel(range.end)}`;
  }

  protected outsideLabel(days: DayKey[]): string {
    return listInLocale(
      days.map((d) => this.dayLabel(d)),
      this.language.current(),
    );
  }

  private dayAria(day: DayKey, blocks: readonly MatchdayBlock[]): string {
    const [y, m, d] = day.split('-').map(Number);
    const date = new Intl.DateTimeFormat(this.language.current(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date(y, m - 1, d));
    const games = blocks
      .filter((b) => b.games[day])
      .map((b) =>
        this.translate.instant('periodCalendar.dayGames', {
          round: this.roundName(b),
          count: b.games[day],
        }),
      );
    return games.length
      ? `${date}: ${games.join(', ')}`
      : `${date}: ${this.translate.instant('periodCalendar.noGames')}`;
  }
}

function daysIn(range: DayRange): number {
  let n = 1;
  for (let d = range.start; d < range.end; d = addDays(d, 1)) n++;
  return n;
}
