import { TemporaryStanding } from '@core/models';

/**
 * How many places a participant moves if the round ended now: positive going up (5th → 1st
 * is +4), negative going down, 0 when they stay put — or when the API did not say where they
 * stand today.
 */
export function positionMovement(
  row: Pick<TemporaryStanding, 'position' | 'currentPosition'>,
): number {
  return row.currentPosition ? row.currentPosition - row.position : 0;
}

/**
 * The movement as sent text — " ▲4", " ▼2", or nothing when there is none. Leading space
 * included, so a line without movement reads exactly as before. ▲/▼ are geometric shapes, not
 * emoji: WhatsApp renders them in the text colour.
 */
export function movementMark(movement: number): string {
  if (movement > 0) return ` ▲${movement}`;
  if (movement < 0) return ` ▼${-movement}`;
  return '';
}
