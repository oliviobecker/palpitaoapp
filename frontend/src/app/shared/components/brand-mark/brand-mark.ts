import { Component, ChangeDetectionStrategy, input } from '@angular/core';

/**
 * The product mark: a football on a rounded green tile. Drawn as an inline SVG so it
 * looks the same on every platform (an emoji does not) and follows the accent token in
 * both themes. Decorative: the brand name always sits next to it.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-brand-mark',
  template: `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      [attr.width]="size()"
      [attr.height]="size()"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="16" fill="var(--bs-primary)" />
      <circle cx="32" cy="32" r="17" fill="#ffffff" />
      <g fill="#10261a">
        <polygon points="32,25 38,29.5 35.7,36.5 28.3,36.5 26,29.5" />
        <polygon points="32,15.2 36,18 33.5,22.5 30.5,22.5 28,18" />
        <polygon points="47.7,37.5 44.5,41 39.5,38.5 40.5,34 45,33.5" />
        <polygon points="16.3,37.5 19.5,41 24.5,38.5 23.5,34 19,33.5" />
      </g>
    </svg>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        line-height: 0;
        flex: none;
      }
    `,
  ],
})
export class BrandMark {
  /** Side of the square tile, in px. */
  readonly size = input<number>(32);
}
