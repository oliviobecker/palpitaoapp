using Palpitao.Domain.Enums;

namespace Palpitao.Domain.Entities;

public class RoundMatch
{
    public Guid Id { get; set; }

    public Guid RoundId { get; set; }

    public Competition Competition { get; set; }

    public MatchPhase Phase { get; set; } = MatchPhase.Regular;

    /// <summary>
    /// The competition's own round the match belongs to ("Premier League matchday 15", "FA Cup
    /// third round" → 15, 3) — not the pool's <see cref="Entities.Round.Number"/>. Informational
    /// only: scoring never reads it. Null when the source did not say and no admin typed it in.
    /// </summary>
    public int? CompetitionMatchday { get; set; }

    public Guid HomeTeamId { get; set; }

    public Guid AwayTeamId { get; set; }

    public DateTime StartsAt { get; set; }

    /// <summary>Display order of the match within the round.</summary>
    public int Order { get; set; }

    // Final result (null until the match is finished / result is entered).
    public int? HomeScore { get; set; }
    public int? AwayScore { get; set; }
    public bool IsFinished { get; set; }

    /// <summary>Live status (NotStarted/InProgress/Finished/Postponed/Cancelled).</summary>
    public MatchStatus Status { get; set; } = MatchStatus.NotStarted;

    /// <summary>
    /// Where the current result came from: <see cref="ManualResultSource"/> for an admin's entry,
    /// otherwise the name of the results provider that wrote it.
    /// </summary>
    public string? ResultSource { get; set; }

    /// <summary>A result an admin typed in — the pool's source of truth, never overwritten by a
    /// results provider.</summary>
    public const string ManualResultSource = "Manual";

    /// <summary>Identifier of the match on the external results source, when known.</summary>
    public string? ExternalMatchId { get; set; }

    /// <summary>URL of the match on the external results source, when known.</summary>
    public string? ExternalMatchUrl { get; set; }

    /// <summary>Timestamp of the last result update (manual or via refresh).</summary>
    public DateTime? LastResultUpdatedAt { get; set; }

    /// <summary>
    /// Optional manual override of the computed multiplier. When set, requires a
    /// justification and bypasses the automatic rules.
    /// </summary>
    public int? ManualMultiplierOverride { get; set; }

    public string? ManualMultiplierJustification { get; set; }

    public DateTime CreatedAt { get; set; }

    // Navigation
    public Round? Round { get; set; }
    public Team? HomeTeam { get; set; }
    public Team? AwayTeam { get; set; }
    public ICollection<Prediction> Predictions { get; set; } = new List<Prediction>();
}
