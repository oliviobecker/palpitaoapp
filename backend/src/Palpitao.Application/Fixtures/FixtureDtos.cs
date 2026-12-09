using Palpitao.Domain.Enums;

namespace Palpitao.Application.Fixtures;

/// <summary>Request to search external fixtures available in a period.</summary>
public class SearchFixturesRequest
{
    public DateTime? StartDate { get; set; }

    public DateTime? EndDate { get; set; }

    /// <summary>
    /// Competitions to include. When empty, every competition the season's certame allows
    /// is used (or all tracked competitions when neither a round nor a season is given).
    /// </summary>
    public List<Competition> Competitions { get; set; } = new();

    /// <summary>
    /// Optional round being edited; used to flag fixtures already added to it and to scope
    /// the search to its season's certame.
    /// </summary>
    public Guid? RoundId { get; set; }

    /// <summary>
    /// Optional season to scope the search by, for the round-creation flow where the round
    /// does not exist yet. Ignored when <see cref="RoundId"/> is given.
    /// </summary>
    public Guid? SeasonId { get; set; }
}

/// <summary>A candidate fixture returned by an <c>IFixtureProvider</c>.</summary>
public class FixtureCandidateDto
{
    public string ExternalId { get; set; } = string.Empty;
    public Competition Competition { get; set; }
    public MatchPhase Phase { get; set; } = MatchPhase.Regular;

    /// <summary>The competition's own round ("Matchday 15" → 15), when the provider says.</summary>
    public int? CompetitionMatchday { get; set; }
    public string HomeTeamName { get; set; } = string.Empty;
    public string AwayTeamName { get; set; } = string.Empty;
    public DateTime StartsAt { get; set; }
    public string Source { get; set; } = string.Empty;

    /// <summary>True when the two teams form a classic pair (Big Seven or the Championship rivals).</summary>
    public bool IsClassicMatch { get; set; }
    public int SuggestedMultiplier { get; set; } = 1;
    public bool IsAlreadyAddedToRound { get; set; }

    /// <summary>
    /// The number of another round of the same season that already holds this match (null when
    /// none): a match can be in one round per season only, so the picker locks it.
    /// </summary>
    public int? ExistingRoundNumber { get; set; }

    /// <summary>The part of that round ("10.2" → 2), 0 for a standalone round.</summary>
    public int? ExistingRoundPart { get; set; }
}

public class SearchFixturesResponse
{
    public string Source { get; set; } = string.Empty;
    public List<FixtureCandidateDto> Fixtures { get; set; } = new();
}

/// <summary>A single fixture the admin selected to import into a round.</summary>
public class ImportFixtureItem
{
    public string ExternalId { get; set; } = string.Empty;

    public Competition Competition { get; set; }

    public MatchPhase Phase { get; set; } = MatchPhase.Regular;

    /// <summary>The competition's own round, echoed back from the candidate.</summary>
    public int? CompetitionMatchday { get; set; }

    public string HomeTeamName { get; set; } = string.Empty;

    public string AwayTeamName { get; set; } = string.Empty;

    public DateTime StartsAt { get; set; }

    public string? Source { get; set; }
}

public class ImportFixturesRequest
{
    public List<ImportFixtureItem> Fixtures { get; set; } = new();

    /// <summary>
    /// Required to import more than one League One match into the same round.
    /// </summary>
    public string? LeagueOneJustification { get; set; }
}

public class ImportFixturesResponse
{
    public int ImportedCount { get; set; }
    public int SkippedDuplicateCount { get; set; }
    public int CreatedTeamCount { get; set; }
    public List<string> SkippedDuplicates { get; set; } = new();
}
