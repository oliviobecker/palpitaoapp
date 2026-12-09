using Microsoft.EntityFrameworkCore;
using Palpitao.Application.Abstractions;
using Palpitao.Domain.Common;
using Palpitao.Domain.Enums;

namespace Palpitao.Application.Fixtures;

/// <summary>
/// The matches already in a season's rounds, to keep one real-world match out of two rounds of
/// the same season. A match is the same when the provider id matches, or when competition, phase,
/// home and away clubs all do — a league pairing is played once per season and a cup tie once per
/// phase, so the kickoff (which moves when a game is rescheduled) is deliberately not part of it.
/// Cancelled rounds don't count: their matches are free to be used again.
/// </summary>
public sealed class SeasonMatchIndex
{
    /// <summary>A round that already holds the match.</summary>
    public sealed record Holder(Guid RoundId, int Number, int Part, Guid MatchId);

    private sealed record Entry(
        Guid MatchId, Guid RoundId, int Number, int Part, Competition Competition, MatchPhase Phase,
        Guid HomeTeamId, Guid AwayTeamId, string Home, string Away, string? ExternalId);

    private readonly List<Entry> _entries;

    private SeasonMatchIndex(List<Entry> entries) => _entries = entries;

    public static async Task<SeasonMatchIndex> LoadAsync(IAppDbContext db, Guid seasonId, CancellationToken ct)
    {
        var rows = await db.RoundMatches
            .Where(m => m.Round!.SeasonId == seasonId && m.Round.Status != RoundStatus.Cancelled)
            .Select(m => new
            {
                m.Id,
                m.RoundId,
                m.Round!.Number,
                m.Round.Part,
                m.Competition,
                m.Phase,
                m.HomeTeamId,
                m.AwayTeamId,
                Home = m.HomeTeam!.Name,
                Away = m.AwayTeam!.Name,
                m.ExternalMatchId,
            })
            .ToListAsync(ct);

        return new SeasonMatchIndex(rows
            .Select(r => new Entry(
                r.Id, r.RoundId, r.Number, r.Part, r.Competition, r.Phase, r.HomeTeamId, r.AwayTeamId,
                FootballReference.Canonical(r.Home), FootballReference.Canonical(r.Away), r.ExternalMatchId))
            .ToList());
    }

    /// <summary>The round holding a provider fixture (matched by id or by clubs' names), if any.</summary>
    public Holder? Find(
        Competition competition, MatchPhase phase, string homeTeamName, string awayTeamName, string? externalId,
        Guid? exceptRoundId = null)
    {
        var home = FootballReference.Canonical(homeTeamName);
        var away = FootballReference.Canonical(awayTeamName);
        var id = string.IsNullOrWhiteSpace(externalId) ? null : externalId.Trim();
        var hit = _entries.FirstOrDefault(e =>
            e.RoundId != exceptRoundId &&
            ((id is not null && e.ExternalId == id) ||
             (e.Competition == competition && e.Phase == phase && e.Home == home && e.Away == away)));
        return hit is null ? null : new Holder(hit.RoundId, hit.Number, hit.Part, hit.MatchId);
    }

    /// <summary>The round holding a match between two catalogue clubs, if any (the match being edited aside).</summary>
    public Holder? Find(
        Competition competition, MatchPhase phase, Guid homeTeamId, Guid awayTeamId, Guid? exceptMatchId = null)
    {
        var hit = _entries.FirstOrDefault(e =>
            e.MatchId != exceptMatchId &&
            e.Competition == competition && e.Phase == phase &&
            e.HomeTeamId == homeTeamId && e.AwayTeamId == awayTeamId);
        return hit is null ? null : new Holder(hit.RoundId, hit.Number, hit.Part, hit.MatchId);
    }
}
