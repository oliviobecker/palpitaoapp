using Palpitao.Domain.Enums;

namespace Palpitao.Application.Results;

/// <summary>A match result coming from an external results source.</summary>
public class ExternalMatchResultDto
{
    public string? ExternalMatchId { get; set; }
    public string? ExternalMatchUrl { get; set; }

    /// <summary>
    /// Competition the row was read from, when the provider knows it. Two clubs can meet in more
    /// than one competition, so this keeps a cup tie from being matched onto the league fixture.
    /// </summary>
    public Competition? Competition { get; set; }

    /// <summary>The competition's own round ("Matchday 15" → 15), when the provider says.</summary>
    public int? CompetitionMatchday { get; set; }

    public string HomeTeamName { get; set; } = string.Empty;
    public string AwayTeamName { get; set; } = string.Empty;
    public int? HomeScore { get; set; }
    public int? AwayScore { get; set; }
    public MatchStatus Status { get; set; } = MatchStatus.NotStarted;
}

/// <summary>Response of the admin "refresh results" action.</summary>
public class RefreshResultsResponse
{
    public string Message { get; set; } = string.Empty;
    public Guid RoundId { get; set; }
    public string Provider { get; set; } = string.Empty;
    public bool ProviderEnabled { get; set; }
    public int UpdatedMatches { get; set; }

    /// <summary>
    /// Matches in the round the provider had nothing for — usually a club spelled differently by
    /// the source. Zero when no external provider is active.
    /// </summary>
    public int UnmatchedMatches { get; set; }

    public int FinishedMatches { get; set; }
    public int InProgressMatches { get; set; }
    public int NotStartedMatches { get; set; }
    public int PostponedMatches { get; set; }
    public int CancelledMatches { get; set; }
    public DateTime? TemporaryStandingsUpdatedAt { get; set; }
}

public class TemporaryStandingDto
{
    /// <summary>Posição projetada: a classificação geral como ficaria com a rodada encerrada agora.</summary>
    public int Position { get; set; }

    /// <summary>
    /// Posição hoje, pelo total oficial, entre os mesmos participantes desta lista — a
    /// diferença para <see cref="Position"/> é quanto a rodada faz subir ou cair.
    /// </summary>
    public int CurrentPosition { get; set; }

    public Guid UserId { get; set; }
    public string Name { get; set; } = string.Empty;
    public int RoundTemporaryPoints { get; set; }
    public int CurrentOfficialTotalPoints { get; set; }
    public int ProjectedTotalPoints { get; set; }
    public int ComputedMatches { get; set; }
    public int RemainingMatches { get; set; }

    /// <summary>
    /// O participante não completou os palpites e o prazo já fechou, então ele entra como
    /// ausente quando a rodada for pontuada. É projeção, não fato consumado: nenhuma punição
    /// ou eliminação foi aplicada aqui, e os pontos calculados não são zerados.
    /// </summary>
    public bool WillBeAbsent { get; set; }
}

public class TemporaryStandingsDto
{
    public Guid RoundId { get; set; }
    public int RoundNumber { get; set; }

    /// <summary>0 = rodada avulsa; 1..k = parte de uma rodada jogada em partes ("10.2").</summary>
    public int RoundPart { get; set; }

    public bool IsTemporary { get; set; } = true;
    public RoundStatus RoundStatus { get; set; }
    public DateTime? LastUpdatedAt { get; set; }
    public int ComputedMatches { get; set; }
    public int RemainingMatches { get; set; }
    public List<TemporaryStandingDto> Standings { get; set; } = new();
}
