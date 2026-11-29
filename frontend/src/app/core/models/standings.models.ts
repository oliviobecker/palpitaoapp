// Season standings and the live (temporary) standings of a round in play.
import { RoundStatus } from './enums';

export interface Standing {
  position: number;
  userId: string;
  name: string;
  totalPoints: number;
  playedRounds: number;
  absenceCount: number;
  penaltyPoints: number;
  isEliminated: boolean;
}

export interface TemporaryStanding {
  /** Projected position: the season standings as they would read with the round over now. */
  position: number;
  /**
   * Position today on the official totals, among the same participants. Unset by an API that
   * predates it — then no movement is shown.
   */
  currentPosition?: number;
  userId: string;
  name: string;
  roundTemporaryPoints: number;
  currentOfficialTotalPoints: number;
  projectedTotalPoints: number;
  computedMatches: number;
  remainingMatches: number;
  /** Heading for an absence when the round is scored. Projection: nothing was applied yet. */
  willBeAbsent: boolean;
}

export interface TemporaryStandings {
  roundId: string;
  roundNumber: number;
  /** 0 for a standalone round; 1..k for the parts of a round played in parts ("10.2"). */
  roundPart?: number;
  isTemporary: boolean;
  roundStatus: RoundStatus;
  lastUpdatedAt?: string | null;
  computedMatches: number;
  remainingMatches: number;
  standings: TemporaryStanding[];
}
