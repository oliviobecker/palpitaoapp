import { Injectable, inject, signal } from '@angular/core';
import { AdminRegistrationRequestsService } from '@core/services/admin/admin-registration-requests.service';

/**
 * How many registration requests are waiting, shared by the admin menu badge, the panel's
 * to-do list and the requests page. Provided by the admin layout, so it is fetched once
 * per visit to the admin area instead of once per component.
 */
@Injectable()
export class PendingRequestsStore {
  private readonly api = inject(AdminRegistrationRequestsService);
  private readonly _count = signal(0);

  readonly count = this._count.asReadonly();

  /** Best-effort: a failure just leaves the badge hidden. */
  refresh(): void {
    this.api.listRegistrationRequests().subscribe({
      next: (list) => this._count.set(Array.isArray(list) ? list.length : 0),
      error: () => this._count.set(0),
    });
  }

  /** Lets the requests page publish the count it already loaded. */
  set(count: number): void {
    this._count.set(count);
  }
}
