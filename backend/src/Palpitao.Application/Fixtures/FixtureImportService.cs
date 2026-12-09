using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Palpitao.Application.Abstractions;
using Palpitao.Application.Audit;
using Palpitao.Application.Common.Exceptions;
using Palpitao.Application.Groups;
using Palpitao.Application.Scoring;
using Palpitao.Domain.Common;
using Palpitao.Domain.Entities;
using Palpitao.Domain.Enums;
using Palpitao.Domain.Scoring;
using Palpitao.Domain.Tournaments;

namespace Palpitao.Application.Fixtures;

public class FixtureImportService : IFixtureImportService
{
    private static readonly IReadOnlyDictionary<Guid, Competition> NoClassicTeams = new Dictionary<Guid, Competition>();

    private readonly IAppDbContext _db;
    private readonly IFixtureProvider _provider;
    private readonly IScoringService _scoring;
    private readonly ISeasonScoringConfigService _config;
    private readonly IAuditService _audit;
    private readonly ICurrentGroupService _current;
    private readonly FixtureOptions _options;

    public FixtureImportService(
        IAppDbContext db,
        IFixtureProvider provider,
        IScoringService scoring,
        ISeasonScoringConfigService config,
        IAuditService audit,
        ICurrentGroupService current,
        IOptions<FixtureOptions> options)
    {
        _db = db;
        _provider = provider;
        _scoring = scoring;
        _config = config;
        _audit = audit;
        _current = current;
        _options = options.Value;
    }

    // -----------------------------------------------------------------------
    // Search
    // -----------------------------------------------------------------------
    public async Task<SearchFixturesResponse> SearchAsync(
        SearchFixturesRequest request, Guid actingUserId, CancellationToken ct)
    {
        if (!_options.EnableExternalFixtureImport)
        {
            throw new BusinessRuleException("fixtures.importDisabled");
        }

        if (request.StartDate is null || request.EndDate is null)
        {
            throw new BusinessRuleException("round.startEndRequired");
        }

        var start = ToUtc(request.StartDate.Value);
        var end = ToUtc(request.EndDate.Value);
        if (end < start)
        {
            throw new BusinessRuleException("fixtures.endBeforeStart");
        }

        // Only competitions the system tracks (ignore the rest), scoped to the season's
        // certame when we know it — so an England search never queries the World Cup and
        // the FA Cup disappears once the season turns it off.
        var requested = request.Competitions.Count > 0
            ? request.Competitions.Distinct().ToList()
            : Enum.GetValues<Competition>().ToList();

        var competitions = await ScopeToSeasonAsync(requested, request, ct);
        if (competitions.Count == 0)
        {
            // An empty list means "every competition" to the providers, so nothing may be
            // sent downstream: the only correct answer here is no fixtures at all.
            _audit.Add(actingUserId, "FixturesSearched", nameof(Round), request.RoundId?.ToString(),
                new { request.StartDate, request.EndDate, competitions, source = _provider.SourceName, found = 0 });
            await _db.SaveChangesAsync(ct);
            return new SearchFixturesResponse { Source = _provider.SourceName };
        }

        IReadOnlyList<FixtureCandidateDto> candidates;
        try
        {
            candidates = await _provider.SearchFixturesAsync(start, end, competitions, ct);
        }
        catch (BusinessRuleException)
        {
            _audit.Add(actingUserId, "FixtureSearchFailed", nameof(Round), request.RoundId?.ToString(),
                new { request.StartDate, request.EndDate, source = _provider.SourceName });
            await _db.SaveChangesAsync(ct);
            throw;
        }

        // Existing matches of the round being edited (to flag duplicates in the UI).
        var existingKeys = new HashSet<string>();
        if (request.RoundId is Guid roundId)
        {
            var existing = await _db.RoundMatches
                .Where(m => m.RoundId == roundId)
                .Include(m => m.HomeTeam)
                .Include(m => m.AwayTeam)
                .ToListAsync(ct);

            foreach (var m in existing)
            {
                existingKeys.Add(MatchKey(m.HomeTeam?.Name ?? string.Empty, m.AwayTeam?.Name ?? string.Empty, m.StartsAt));
            }
        }

        // Suggested multiplier: use the target round's season ruleset when known (so a
        // custom config is reflected); otherwise the tournament-type defaults inferred from
        // the candidate's competition. Classic detection uses the team names (the candidate
        // teams may not exist in the catalogue yet), so the values come from the table.
        var roundRuleSet = request.RoundId is Guid ruleRoundId
            ? await _config.GetRuleSetForRoundAsync(ruleRoundId, ct)
            : null;

        // Matches already in another round of the season are locked in the picker.
        var seasonId = request.RoundId is Guid seasonRoundId
            ? await _db.Rounds.Where(r => r.Id == seasonRoundId).Select(r => (Guid?)r.SeasonId).FirstOrDefaultAsync(ct)
            : request.SeasonId;
        var seasonMatches = seasonId is Guid sid ? await SeasonMatchIndex.LoadAsync(_db, sid, ct) : null;

        foreach (var c in candidates.OfType<FixtureCandidateDto>())
        {
            c.IsClassicMatch = FootballReference.IsClassicPair(c.HomeTeamName, c.AwayTeamName);
            var ruleSet = roundRuleSet ?? ScoringDefaults.ForTournamentType(
                c.Competition == Competition.FifaWorldCup ? TournamentType.FifaWorldCup : TournamentType.PalpitaoEngland,
                NoClassicTeams);
            c.SuggestedMultiplier = _scoring.GetMultiplier(ruleSet, c.Competition, c.Phase, c.IsClassicMatch);
            c.Source = string.IsNullOrWhiteSpace(c.Source) ? _provider.SourceName : c.Source;
            c.IsAlreadyAddedToRound = existingKeys.Contains(MatchKey(c.HomeTeamName, c.AwayTeamName, c.StartsAt));
            var holder = seasonMatches?.Find(
                c.Competition, c.Phase, c.HomeTeamName, c.AwayTeamName, c.ExternalId, exceptRoundId: request.RoundId);
            c.ExistingRoundNumber = holder?.Number;
            c.ExistingRoundPart = holder?.Part;
        }

        var ordered = candidates
            .OrderBy(c => c.StartsAt)
            .ThenBy(c => c.Competition)
            .ToList();

        _audit.Add(actingUserId, "FixturesSearched", nameof(Round), request.RoundId?.ToString(),
            new { request.StartDate, request.EndDate, competitions, source = _provider.SourceName, found = ordered.Count });
        await _db.SaveChangesAsync(ct);

        return new SearchFixturesResponse { Source = _provider.SourceName, Fixtures = ordered };
    }

    /// <summary>
    /// Narrows the requested competitions to the ones the target season's certame allows,
    /// dropping the FA Cup when the season has it turned off. The season comes from the
    /// round being edited, or from <c>SeasonId</c> in the round-creation flow (where no
    /// round exists yet). Without either, the request is left untouched.
    /// </summary>
    private async Task<List<Competition>> ScopeToSeasonAsync(
        List<Competition> requested, SearchFixturesRequest request, CancellationToken ct)
    {
        // Both queries run through the tenant query filter, so another group's id is
        // simply not found.
        var season = request.RoundId is Guid roundId
            ? await _db.Rounds
                .Where(r => r.Id == roundId)
                .Select(r => new { r.Season!.TournamentType, r.Season!.FaCupEnabled })
                .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("notFound.round")
            : request.SeasonId is Guid seasonId
                ? await _db.Seasons
                    .Where(s => s.Id == seasonId)
                    .Select(s => new { s.TournamentType, s.FaCupEnabled })
                    .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("notFound.season")
                : null;

        if (season is null)
        {
            return requested;
        }

        var allowed = TournamentRules.AllowedCompetitions(season.TournamentType)
            .Where(c => season.FaCupEnabled || c != Competition.FACup);

        return requested.Intersect(allowed).ToList();
    }

    // -----------------------------------------------------------------------
    // Import
    // -----------------------------------------------------------------------
    public async Task<ImportFixturesResponse> ImportAsync(
        Guid roundId, ImportFixturesRequest request, Guid actingUserId, CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);
        var round = await _db.Rounds
            .Include(r => r.Matches).ThenInclude(m => m.HomeTeam)
            .Include(r => r.Matches).ThenInclude(m => m.AwayTeam)
            .FirstOrDefaultAsync(r => r.Id == roundId && r.GroupId == groupId, ct)
            ?? throw new NotFoundException("notFound.round");

        if (round.Status is RoundStatus.Locked or RoundStatus.Scored or RoundStatus.Cancelled)
        {
            throw new BusinessRuleException("round.cannotEditClosed");
        }

        var selected = request.Fixtures ?? new List<ImportFixtureItem>();
        if (selected.Count == 0)
        {
            throw new BusinessRuleException("fixtures.selectNone");
        }

        // Reject fixtures whose competition/phase do not match the season's certame
        // type (e.g. a Premier League fixture into a FIFA World Cup round), and FA Cup
        // fixtures when the season has the competition turned off.
        var season = await _db.Seasons
            .Where(s => s.Id == round.SeasonId)
            .Select(s => new { s.TournamentType, s.FaCupEnabled })
            .FirstAsync(ct);
        foreach (var item in selected)
        {
            if (!TournamentRules.IsCompetitionAllowed(season.TournamentType, item.Competition))
            {
                throw new BusinessRuleException("tournament.competitionNotAllowed");
            }
            if (item.Competition == Competition.FACup && !season.FaCupEnabled)
            {
                throw new BusinessRuleException("season.faCupDisabled");
            }
            if (!TournamentRules.IsPhaseAllowed(season.TournamentType, item.Phase))
            {
                throw new BusinessRuleException("tournament.phaseNotAllowed");
            }
        }

        // One real match, one round per season: a fixture already in another round is refused
        // (the picker locks it, so this only fires on a stale screen or a crafted request).
        var seasonMatches = await SeasonMatchIndex.LoadAsync(_db, round.SeasonId, ct);
        foreach (var item in selected)
        {
            if (seasonMatches.Find(item.Competition, item.Phase, item.HomeTeamName, item.AwayTeamName,
                    item.ExternalId, exceptRoundId: round.Id) is not null)
            {
                throw new BusinessRuleException("match.alreadyInSeason");
            }
        }

        // Keys already in the round + accumulating as we add (dedupe within batch).
        var seen = new HashSet<string>();
        foreach (var m in round.Matches)
        {
            seen.Add(MatchKey(m.HomeTeam?.Name ?? string.Empty, m.AwayTeam?.Name ?? string.Empty, m.StartsAt));
        }

        // League One guard: how many would the round end up with?
        var leagueOneExisting = round.Matches.Count(m => m.Competition == Competition.LeagueOne);

        var teamCache = await _db.Teams.ToListAsync(ct);
        var createdTeams = 0;
        var imported = 0;
        var skipped = new List<string>();
        var leagueOneAfter = leagueOneExisting;

        foreach (var item in selected)
        {
            var startsAt = ToUtc(item.StartsAt);
            var key = MatchKey(item.HomeTeamName, item.AwayTeamName, startsAt);
            if (seen.Contains(key))
            {
                skipped.Add($"{item.HomeTeamName} x {item.AwayTeamName}");
                continue;
            }

            if (string.Equals(FootballReference.Canonical(item.HomeTeamName), FootballReference.Canonical(item.AwayTeamName), StringComparison.Ordinal))
            {
                throw new BusinessRuleException("match.sameTeam");
            }

            if (item.Competition == Competition.LeagueOne)
            {
                leagueOneAfter++;
                if (leagueOneAfter > 1 && string.IsNullOrWhiteSpace(request.LeagueOneJustification))
                {
                    throw new BusinessRuleException("fixtures.leagueOneSingle");
                }
            }

            var home = ResolveTeam(teamCache, item.HomeTeamName, item.Competition, ref createdTeams, actingUserId);
            var away = ResolveTeam(teamCache, item.AwayTeamName, item.Competition, ref createdTeams, actingUserId);

            var match = new RoundMatch
            {
                Id = Guid.NewGuid(),
                RoundId = round.Id,
                Competition = item.Competition,
                Phase = item.Phase,
                CompetitionMatchday = item.CompetitionMatchday,
                HomeTeamId = home.Id,
                AwayTeamId = away.Id,
                StartsAt = startsAt,
                Order = round.Matches.Count + imported,
                // Keeping the provider's id turns the results refresh into an exact join instead
                // of a bet on both sides spelling the clubs the same way.
                ExternalMatchId = ExternalId(item.ExternalId),
                CreatedAt = DateTime.UtcNow,
            };
            // Set navigation so the dedupe key reflects newly added rows too.
            match.HomeTeam = home;
            match.AwayTeam = away;
            round.Matches.Add(match);
            _db.RoundMatches.Add(match);

            seen.Add(key);
            imported++;
        }

        if (imported == 0)
        {
            // Everything selected was a duplicate.
            _audit.Add(actingUserId, "FixturesImportSkipped", nameof(Round), round.Id.ToString(),
                new { skippedDuplicates = skipped });
            await _db.SaveChangesAsync(ct);
            return new ImportFixturesResponse
            {
                ImportedCount = 0,
                SkippedDuplicateCount = skipped.Count,
                CreatedTeamCount = 0,
                SkippedDuplicates = skipped,
            };
        }

        // Recompute the prediction deadline when the round is already published.
        if (round.Status == RoundStatus.Published && round.Matches.Count > 0)
        {
            round.FirstMatchStartsAt = round.Matches.Min(m => m.StartsAt);
        }

        _audit.Add(actingUserId, "FixturesImported", nameof(Round), round.Id.ToString(),
            new { imported, skippedDuplicates = skipped, createdTeams, source = _provider.SourceName });
        await _db.SaveChangesAsync(ct);

        return new ImportFixturesResponse
        {
            ImportedCount = imported,
            SkippedDuplicateCount = skipped.Count,
            CreatedTeamCount = createdTeams,
            SkippedDuplicates = skipped,
        };
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------
    private Team ResolveTeam(List<Team> cache, string name, Competition competition, ref int createdCount, Guid actingUserId)
    {
        var normalized = FootballReference.Canonical(name);
        var existing = cache.FirstOrDefault(t => FootballReference.Canonical(t.Name) == normalized);
        if (existing is not null)
        {
            return existing;
        }

        var team = TeamFactory.Create(name, competition);
        _db.Teams.Add(team);
        cache.Add(team);
        createdCount++;
        _audit.Add(actingUserId, "TeamAutoCreated", nameof(Team), team.Id.ToString(),
            new { team.Name, team.IsBigSevenClub });
        return team;
    }

    /// <summary>
    /// The id the admin's client echoed back from the fixture search. It is only ever used as a
    /// join key, so an empty or oversized value is simply dropped — the results refresh then falls
    /// back to matching by team name, as it did before ids were stored.
    /// </summary>
    private static string? ExternalId(string? value)
    {
        var trimmed = value?.Trim();
        return string.IsNullOrEmpty(trimmed) || trimmed.Length > ExternalMatchIdMaxLength ? null : trimmed;
    }

    /// <summary>Matches <c>RoundMatch.ExternalMatchId</c>'s column width.</summary>
    private const int ExternalMatchIdMaxLength = 120;

    // Canonical (not Normalize): this key compares provider spellings against the
    // stored team names, so "Wolves" must dedupe against "Wolverhampton Wanderers".
    private static string MatchKey(string home, string away, DateTime startsAt)
        => $"{FootballReference.Canonical(home)}|{FootballReference.Canonical(away)}|{startsAt:yyyyMMddHHmm}";

    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
    };
}
