import {
  Component,
  ChangeDetectionStrategy,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  computed,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Competition } from '@core/models/enums';
import { FixtureCandidate } from '@core/models';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';
import { competitionLabel, matchdayKey } from '@shared/utils/match.util';
import {
  FixtureDay,
  filterFixtures,
  groupFixturesByDay,
  matchdayOptions,
} from './fixture-selection.util';

export interface FixtureSelectionState {
  items: FixtureCandidate[];
  leagueOneJustification: string | null;
  /** False when more than one League One match is selected without a justification. */
  canSave: boolean;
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
  imports: [TranslatePipe, LocalDatePipe],
  templateUrl: './fixture-selection.html',
})
export class FixtureSelection implements OnChanges {
  @Input() fixtures: FixtureCandidate[] = [];
  @Input() source = '';
  @Output() readonly selectionChange = new EventEmitter<FixtureSelectionState>();

  private readonly fixtureSignal = signal<FixtureCandidate[]>([]);
  protected readonly selected = signal<Set<string>>(new Set());
  protected readonly filterCompetition = signal<string>('');
  /** `Competition:matchday` of the competition round to show, or '' for all. */
  protected readonly filterMatchday = signal<string>('');
  protected readonly filterTeam = signal<string>('');
  protected readonly leagueOneJustification = signal<string>('');
  protected readonly matchdayKey = matchdayKey;
  protected readonly competitionLabel = competitionLabel;

  ngOnChanges(): void {
    // A new search result resets the selection and filters.
    this.fixtureSignal.set(this.fixtures);
    this.selected.set(new Set());
    this.leagueOneJustification.set('');
    this.filterCompetition.set('');
    this.filterMatchday.set('');
    this.filterTeam.set('');
    this.emit();
  }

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
      if (!f.isAlreadyAddedToRound) next.add(f.externalId);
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
    });
  }
}
