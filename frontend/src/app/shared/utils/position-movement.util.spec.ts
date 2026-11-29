import { describe, expect, it } from 'vitest';
import { movementMark, positionMovement } from './position-movement.util';

describe('positionMovement', () => {
  it('is positive for a climb and negative for a fall', () => {
    // Edson: 5th today, leader if the round ended now.
    expect(positionMovement({ currentPosition: 5, position: 1 })).toBe(4);
    expect(positionMovement({ currentPosition: 1, position: 3 })).toBe(-2);
  });

  it('is zero when the position holds', () => {
    expect(positionMovement({ currentPosition: 2, position: 2 })).toBe(0);
  });

  it('is zero when the API did not send the current position', () => {
    expect(positionMovement({ position: 3 })).toBe(0);
  });
});

describe('movementMark', () => {
  it('writes an up or down arrow with the number of places', () => {
    expect(movementMark(4)).toBe(' ▲4');
    expect(movementMark(-2)).toBe(' ▼2');
  });

  it('writes nothing when there is no movement', () => {
    expect(movementMark(0)).toBe('');
  });
});
