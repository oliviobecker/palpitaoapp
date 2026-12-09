using Palpitao.Domain.Enums;

namespace Palpitao.Application.Rounds;

public class CreateMatchRequest
{
    public Competition? Competition { get; set; }

    public MatchPhase? Phase { get; set; }

    /// <summary>The competition's own round (optional, 1–99): what the admin types in when the
    /// match was added by hand or the source never said.</summary>
    public int? CompetitionMatchday { get; set; }

    public Guid HomeTeamId { get; set; }

    public Guid AwayTeamId { get; set; }

    public DateTime? StartsAt { get; set; }

    public int Order { get; set; }

    public int? ManualMultiplierOverride { get; set; }

    public string? ManualMultiplierJustification { get; set; }

    /// <summary>Required to edit matches of a Locked/Scored/Cancelled round.</summary>
    public string? OverrideLockJustification { get; set; }
}

public class UpdateMatchRequest : CreateMatchRequest
{
}

/// <summary>Sets or clears (null) the competition's own round of one match.</summary>
public class SetCompetitionMatchdayRequest
{
    public int? CompetitionMatchday { get; set; }
}

public class MatchDto
{
    public Guid Id { get; set; }
    public Guid RoundId { get; set; }
    public Competition Competition { get; set; }
    public MatchPhase Phase { get; set; }
    public int? CompetitionMatchday { get; set; }
    public Guid HomeTeamId { get; set; }
    public string HomeTeamName { get; set; } = string.Empty;
    public Guid AwayTeamId { get; set; }
    public string AwayTeamName { get; set; } = string.Empty;
    public DateTime StartsAt { get; set; }
    public int Order { get; set; }
    public int? HomeScore { get; set; }
    public int? AwayScore { get; set; }
    public bool IsFinished { get; set; }
    public MatchStatus Status { get; set; } = MatchStatus.NotStarted;
    public DateTime? LastResultUpdatedAt { get; set; }
    public int? ManualMultiplierOverride { get; set; }
    public string? ManualMultiplierJustification { get; set; }
}
