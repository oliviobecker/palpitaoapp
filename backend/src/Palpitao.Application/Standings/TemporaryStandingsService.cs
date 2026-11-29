using Microsoft.EntityFrameworkCore;
using Palpitao.Application.Absences;
using Palpitao.Application.Abstractions;
using Palpitao.Application.Common.Exceptions;
using Palpitao.Application.Groups;
using Palpitao.Application.Results;
using Palpitao.Application.Rounds;
using Palpitao.Application.Scoring;
using Palpitao.Domain.Enums;
using Palpitao.Domain.Scoring;

namespace Palpitao.Application.Standings;

public class TemporaryStandingsService : ITemporaryStandingsService
{
    private readonly IAppDbContext _db;
    private readonly IScoringService _scoring;
    private readonly ISeasonScoringConfigService _config;
    private readonly ICurrentGroupService _current;
    private readonly IAbsenceService _absences;

    public TemporaryStandingsService(
        IAppDbContext db,
        IScoringService scoring,
        ISeasonScoringConfigService config,
        ICurrentGroupService current,
        IAbsenceService absences)
    {
        _db = db;
        _scoring = scoring;
        _config = config;
        _current = current;
        _absences = absences;
    }

    public async Task<TemporaryStandingsDto> GetTemporaryStandingsAsync(Guid roundId, CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);
        // Read-only projection to a DTO: no tracking needed (cheaper, less memory).
        var round = await _db.Rounds
            .AsNoTracking()
            .Include(r => r.Matches).ThenInclude(m => m.HomeTeam)
            .Include(r => r.Matches).ThenInclude(m => m.AwayTeam)
            .FirstOrDefaultAsync(r => r.Id == roundId && r.GroupId == groupId, ct)
            ?? throw new NotFoundException("notFound.round");

        // Matches that contribute now: in-progress or finished, with a score.
        var computable = round.Matches
            .Where(m => (m.Status == MatchStatus.InProgress || m.Status == MatchStatus.Finished)
                && m.HomeScore is not null && m.AwayScore is not null)
            .ToList();

        var dismissed = round.Matches.Count(m => m.Status is MatchStatus.Postponed or MatchStatus.Cancelled);
        var computedMatches = computable.Count;
        var remainingMatches = Math.Max(0, round.Matches.Count - computedMatches - dismissed);

        var dto = new TemporaryStandingsDto
        {
            RoundId = round.Id,
            RoundNumber = round.Number,
            RoundPart = round.Part,
            IsTemporary = true,
            RoundStatus = round.Status,
            LastUpdatedAt = round.ResultsUpdatedAt
                ?? round.Matches.Where(m => m.LastResultUpdatedAt is not null).Max(m => (DateTime?)m.LastResultUpdatedAt),
            ComputedMatches = computedMatches,
            RemainingMatches = remainingMatches,
        };

        if (computable.Count == 0)
        {
            return dto;
        }

        var ruleSet = await _config.GetRuleSetAsync(round.SeasonId, ct);

        var predictions = await _db.Predictions
            .AsNoTracking()
            .Where(p => p.RoundId == roundId)
            .ToListAsync(ct);

        // The whole roster, not just whoever predicted: someone with no predictions has to
        // show up on zero, which is exactly the signal that they are heading for an absence.
        // Active, non-eliminated participants of this round's group (per-group flags).
        var participants = await GroupQueries.ActiveParticipants(_db, round.GroupId)
            .Select(u => new { u.Id, u.Name })
            .ToListAsync(ct);

        // "Absent" is only true once nobody can submit any more -- before the general lock a
        // participant on zero can still send their predictions. Who counts as absent comes
        // from the absence service itself (overrides win), so this label can never drift
        // from what scoring will actually do. For a round played in parts that means every
        // part closed, and the verdict of the whole round — the one the last part records.
        IReadOnlySet<Guid> absentees = new HashSet<Guid>();
        if (RoundWeek.IsClosedForPredictions(round, DateTime.UtcNow))
        {
            var week = await _absences.DetectWeekAbsenteesAsync(round.Id, ct);
            if (week.OtherPartsClosed)
            {
                absentees = week.WeekAbsentees;
            }
        }

        // Total and absence count: the two keys the official ranking sorts on, so the
        // projection below can rank exactly the way scoring the round will.
        var official = await _db.Standings
            .AsNoTracking()
            .Where(s => s.SeasonId == round.SeasonId)
            .Select(s => new { s.UserId, s.TotalPoints, s.AbsenceCount })
            .ToDictionaryAsync(s => s.UserId, ct);

        var rows = new List<(TemporaryStandingDto Row, int Absences)>();
        foreach (var participant in participants)
        {
            var userPredictions = predictions
                .Where(p => p.UserId == participant.Id)
                .ToDictionary(p => p.RoundMatchId);

            var points = 0;
            foreach (var match in computable)
            {
                if (!userPredictions.TryGetValue(match.Id, out var prediction))
                {
                    continue;
                }

                var category = _scoring.GetCategory(
                    ruleSet, prediction.PredictedHomeScore, prediction.PredictedAwayScore,
                    match.HomeScore!.Value, match.AwayScore!.Value);
                var basePoints = _scoring.GetBasePoints(ruleSet, category);
                // Same multiplier rule as the official scoring (manual override wins).
                var multiplier = match.ManualMultiplierOverride ?? _scoring.GetMultiplier(
                    ruleSet, match.Competition, match.Phase,
                    ruleSet.IsClassicPair(match.HomeTeamId, match.AwayTeamId));
                points += basePoints * multiplier;
            }

            // Someone without a standing row yet (no scored round) starts from zero.
            var standing = official.GetValueOrDefault(participant.Id);
            var officialTotal = standing?.TotalPoints ?? 0;
            rows.Add((new TemporaryStandingDto
            {
                UserId = participant.Id,
                Name = participant.Name,
                RoundTemporaryPoints = points,
                CurrentOfficialTotalPoints = officialTotal,
                ProjectedTotalPoints = officialTotal + points,
                ComputedMatches = computedMatches,
                RemainingMatches = remainingMatches,
                WillBeAbsent = absentees.Contains(participant.Id),
            }, standing?.AbsenceCount ?? 0));
        }

        // Where each one stands today. Ranked over this same roster (not read off
        // Standing.Position, which also counts eliminated members) so that the gap between
        // the two positions is the real move the round makes.
        var current = 1;
        foreach (var (row, _) in rows
            .OrderByDescending(r => r.Row.CurrentOfficialTotalPoints)
            .ThenBy(r => r.Absences)
            .ThenBy(r => r.Row.Name, StringComparer.OrdinalIgnoreCase))
        {
            row.CurrentPosition = current++;
        }

        // The season standings as they would read with the round over: projected total, then
        // the official tie-breaks (StandingsService), counting the absence this round is
        // heading for. Ranking by the round's own points instead made a jump to the top
        // invisible — the leader-to-be could sit fifth.
        var position = 1;
        foreach (var (row, _) in rows
            .OrderByDescending(r => r.Row.ProjectedTotalPoints)
            .ThenBy(r => r.Absences + (r.Row.WillBeAbsent ? 1 : 0))
            .ThenBy(r => r.Row.Name, StringComparer.OrdinalIgnoreCase))
        {
            row.Position = position++;
            dto.Standings.Add(row);
        }

        return dto;
    }
}
