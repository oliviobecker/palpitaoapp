import { Component, ChangeDetectionStrategy, computed, input } from '@angular/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-multiplier-badge',
  imports: [],
  template: `
    @if (multiplier() > 1) {
      <span class="badge {{ cls() }}">x{{ multiplier() }}</span>
    }
  `,
})
export class MultiplierBadge {
  readonly multiplier = input.required<number>();

  readonly cls = computed(() => {
    const m = this.multiplier();
    // Amber is the multiplier colour; red is reserved for live/eliminated/destructive.
    return m >= 3 ? 'badge-mult badge-mult--high' : 'badge-mult';
  });
}
