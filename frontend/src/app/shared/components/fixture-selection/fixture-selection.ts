import {
  Component,
  ChangeDetectionStrategy,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LanguageService } from '@core/i18n/language.service';
import { Competition } from '@core/models/enums';
import { FixtureCandidate } from '@core/models';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import {
  MatchdayCarrier,
  competitionLabel,
  listInLocale,
  matchdayKey,
} from '@shared/utils/match.util';
import {
  FixtureDay,
  filterFixtures,
  groupFixturesByDay,
  isLockedElsewhere,
  matchdayOptions,
  mixedMatchdaysLabel,
} from './fixture-selection.util';

export interface FixtureSelectionState {
  items: FixtureCandidate[];
  leagueOneJustification: string | null;
  /** False when more than one League One match is selected without a justification. */
  canSave: boolean;
  /**
   * The competition rounds the selection (with the round's own matches) mixes — "Premier League
   * 16 e 17" — for the parent to confirm before saving; empty when there is no mix.
   */
  mixedMatchdays: string;
}

/**
 * Presentational panel that renders searched fixtures with multi-select:
 * checkbox per match, select all / clear, a counter, competition + competition-round + team
 * filters, grouping by day and the League One justification input. Emits the current
 * selection so the parent decides what to do (create a round then import, or
 * import into an existing round).
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-fixture-selection',
  imports: [TranslatePipe, LocalDatePipe, RoundLabelPipe],
  templateUrl: './fixture-selection.html',
})
export class FixtureSelection implements OnChanges {
  @Input() fixtures: FixtureCandidate[] = [];
  @Input() source = '';
  /** The matches already in the round, so a mix of rounds counts them too. */
  @Input() existing: readonly MatchdayCarrier[] = [];
  @Output() readonly selectionChange = new EventEmitter<FixtureSelectionState>();

  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  private readonly fixtureSignal = signal<FixtureCandidate[]>([]);
  private readonly existingSignal = signal<readonly MatchdayCarrier[]>([]);
  protected readonly selected = signal<Set<string>>(new Set());
  protected readonly filterCompetition = signal<string>('');
  /** `Competition:matchday` of the competition round to show, or '' for all. */
  protected readonly filterMatchday = signal<string>('');
  protected readonly filterTeam = signal<string>('');
  protected readonly leagueOneJustification = signal<string>('');
  protected readonly matchdayKey = matchdayKey;
  protected readonly competitionLabel = competitionLabel;
  protected readonly lockedElsewhere = isLockedElsewhere;

  ngOnChanges(changes: SimpleChanges): void {
    this.existingSignal.set(this.existing);
    if (changes['fixtures']) {
      // Another period keeps what is still on the list (the admin widening the days doesn't
      // lose the picks); a round filter that no longer applies is dropped.
      const available = new Set(
        this.fixtures.filter((f) => !isLockedElsewhere(f)).map((f) => f.externalId),
      );
      this.fixtureSignal.set(this.fixtures);
      this.selected.set(new Set([...this.selected()].filter((id) => available.has(id))));
      if (
        this.filterMatchday() &&
        !this.matchdays().some((o) => o.value === this.filterMatchday())
      ) {
        this.filterMatchday.set('');
      }
    }
    this.emit();
  }

  /** The mix of competition rounds in the selection, worded; empty when none. */
  protected readonly mixedLabel = computed(() =>
    mixedMatchdaysLabel([...this.existingSignal(), ...this.selectedFixtures()], {
      cupRound: (n) => this.translate.instant('matchday.cup', { n }),
      list: (items) => listInLocale(items, this.language.current()),
    }),
  );

  /**
   * Only the competitions the results actually contain, in the enum's canonical order —
   * the search is scoped to the season's certame, so offering the whole enum would list
   * competitions that can never match (another certame's, or a disabled FA Cup).
   */
  protected readonly competitions = computed(() => {
    const present = new Set(this.fixtureSignal().map((f) => f.competition));
    return Object.values(Competition).filter((c) => present.has(c));
  });

  /** The competition rounds the results cover, within the chosen competition. Hidden when empty. */
  protected readonly matchdays = computed(() =>
    matchdayOptions(this.fixtureSignal(), this.filterCompetition()),
  );

  private readonly filtered = computed(() =>
    filterFixtures(this.fixtureSignal(), {
      competition: this.filterCompetition(),
      matchday: this.filterMatchday(),
      team: this.filterTeam(),
    }),
  );

  protected readonly groups = computed<FixtureDay[]>(() => groupFixturesByDay(this.filtered()));

  protected setCompetitionFilter(event: Event): void {
    const competition = (event.target as HTMLSelectElement).value;
    this.filterCompetition.set(competition);
    // A round of another competition would leave the list empty with no visible reason.
    if (competition && !this.filterMatchday().startsWith(`${competition}:`)) {
      this.filterMatchday.set('');
    }
  }

  protected setMatchdayFilter(event: Event): void {
    this.filterMatchday.set((event.target as HTMLSelectElement).value);
  }

  protected setTeamFilter(event: Event): void {
    this.filterTeam.set((event.target as HTMLInputElement).value);
  }

  protected setLeagueOneJustification(event: Event): void {
    this.leagueOneJustification.set((event.target as HTMLInputElement).value);
    this.emit();
  }

  protected toggle(externalId: string): void {
    const next = new Set(this.selected());
    if (next.has(externalId)) next.delete(externalId);
    else next.add(externalId);
    this.selected.set(next);
    this.emit();
  }

  protected selectAll(): void {
    const next = new Set(this.selected());
    for (const f of this.filtered()) {
      if (!f.isAlreadyAddedToRound && !isLockedElsewhere(f)) next.add(f.externalId);
    }
    this.selected.set(next);
    this.emit();
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
    this.emit();
  }

  private selectedFixtures(): FixtureCandidate[] {
    return this.fixtureSignal().filter((f) => this.selected().has(f.externalId));
  }

  protected leagueOneConflict(): boolean {
    return (
      this.selectedFixtures().filter((f) => f.competition === Competition.LeagueOne).length > 1
    );
  }

  private emit(): void {
    const items = this.selectedFixtures();
    const justification = this.leagueOneJustification().trim();
    this.selectionChange.emit({
      items,
      leagueOneJustification: justification || null,
      canSave: !this.leagueOneConflict() || !!justification,
      mixedMatchdays: this.mixedLabel(),
    });
  }
}
