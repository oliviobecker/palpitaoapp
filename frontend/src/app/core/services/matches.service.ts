import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '@env/environment';
import { RoundMatch } from '@core/models';

@Injectable({ providedIn: 'root' })
export class MatchesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/matches`;

  update(id: string, request: unknown): Observable<RoundMatch> {
    return this.http.put<RoundMatch>(`${this.base}/${id}`, request);
  }

  /** Sets (or clears, with null) only the competition's own round; allowed in any round status. */
  setCompetitionMatchday(id: string, competitionMatchday: number | null): Observable<RoundMatch> {
    return this.http.put<RoundMatch>(`${this.base}/${id}/competition-matchday`, {
      competitionMatchday,
    });
  }

  remove(id: string, justification?: string): Observable<void> {
    const query = justification ? `?justification=${encodeURIComponent(justification)}` : '';
    return this.http.delete<void>(`${this.base}/${id}${query}`);
  }

  setResult(id: string, request: { homeScore: number; awayScore: number }): Observable<void> {
    return this.http.post<void>(`${this.base}/${id}/result`, request);
  }
}
