using Microsoft.EntityFrameworkCore;
using Palpitao.Application.Abstractions;
using Palpitao.Application.Audit;
using Palpitao.Application.Common.Exceptions;
using Palpitao.Application.Fixtures;
using Palpitao.Application.Flavio;
using Palpitao.Application.Groups;
using Palpitao.Application.Scoring;
using Palpitao.Domain.Common;
using Palpitao.Domain.Entities;
using Palpitao.Domain.Enums;
using Palpitao.Domain.Rounds;
using Palpitao.Domain.Tournaments;

namespace Palpitao.Application.Rounds;

public class RoundService : IRoundService
{
    private readonly IAppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ICurrentGroupService _current;
    private readonly ISeasonScoringConfigService _config;

    public RoundService(
        IAppDbContext db, IAuditService audit, ICurrentGroupService current, ISeasonScoringConfigService config)
    {
        _db = db;
        _audit = audit;
        _current = current;
        _config = config;
    }

    // -----------------------------------------------------------------------
    // Queries
    // -----------------------------------------------------------------------
    public async Task<IReadOnlyList<RoundSummaryDto>> GetAllAsync(CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);
        return await _db.Rounds
            .Where(r => r.GroupId == groupId)
            .OrderBy(r => r.Number)
            .ThenBy(r => r.Part)
            .Select(r => new RoundSummaryDto
            {
                Id = r.Id,
                SeasonId = r.SeasonId,
                Number = r.Number,
                Part = r.Part,
                Title = r.Title,
                Status = r.Status,
                StartDate = r.StartDate,
                EndDate = r.EndDate,
                FirstMatchStartsAt = r.FirstMatchStartsAt,
                PublishedAt = r.PublishedAt,
                LockedAt = r.LockedAt,
                MatchCount = r.Matches.Count,
                TournamentType = r.Season!.TournamentType,
                AllowParticipantsToViewOthersPredictions = r.Season!.AllowParticipantsToViewOthersPredictions,
                AllowParticipantsToSubmitPredictions = r.Season!.AllowParticipantsToSubmitPredictions,
                FaCupEnabled = r.Season!.FaCupEnabled,
            })
            .ToListAsync(ct);
    }

    public async Task<RoundDto> GetByIdAsync(Guid roundId, CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);
        // Read-only DTO mapping: no change tracking needed.
        var round = await _db.Rounds
            .AsNoTracking()
            .Include(r => r.Matches).ThenInclude(m => m.HomeTeam)
            .Include(r => r.Matches).ThenInclude(m => m.AwayTeam)
            .FirstOrDefaultAsync(r => r.Id == roundId && r.GroupId == groupId, ct)
            ?? throw new NotFoundException("notFound.round");

        var dto = MapRound(round);
        var season = await _db.Seasons
            .Where(s => s.Id == round.SeasonId)
            .Select(s => new
            {
                s.TournamentType,
                s.AllowParticipantsToViewOthersPredictions,
                s.AllowParticipantsToSubmitPredictions,
                s.FaCupEnabled,
            })
            .FirstAsync(ct);
        dto.TournamentType = season.TournamentType;
        dto.AllowParticipantsToViewOthersPredictions = season.AllowParticipantsToViewOthersPredictions;
        dto.AllowParticipantsToSubmitPredictions = season.AllowParticipantsToSubmitPredictions;
        dto.FaCupEnabled = season.FaCupEnabled;
        dto.Flavio = await BuildFlavioAsync(round, ct);
        dto.Week = await BuildWeekAsync(round, ct);
        return dto;
    }

    /// <summary>
    /// The round among the rounds sharing its number: which part decides the absences, whether
    /// it can be finalized yet, and a preview of joining the previous round or leaving this one
    /// — worked out by the same planner that applies them, so the screen never promises a move
    /// the server would refuse.
    /// </summary>
    private async Task<RoundWeekDto> BuildWeekAsync(Round round, CancellationToken ct)
    {
        var season = await _db.Rounds
            .AsNoTracking()
            .Where(r => r.SeasonId == round.SeasonId)
            .Select(r => new RoundSlot(r.Id, r.Number, r.Part, r.Status, r.CreatedAt))
            .ToListAsync(ct);

        var parts = season.Where(r => r.Number == round.Number).OrderBy(r => r.Part).ToList();
        var siblings = parts.Where(r => r.Id != round.Id && r.Status != RoundStatus.Cancelled).ToList();
        var decides = siblings.All(s => s.Part < round.Part);

        // The same test the delete itself makes: leftover results also mean a replay. Only a
        // cancelled round can have any (a Draft one never got that far).
        var deletion = RoundWeekPlanner.PlanDelete(season, round.Id);
        var deleteReplaysLeftovers = deletion.Allowed
            && round.Status == RoundStatus.Cancelled
            && await RoundScoringRows.ExistAsync(_db, round.Id, ct);

        return new RoundWeekDto
        {
            Parts = parts
                .Select(p => new RoundWeekPartDto { Id = p.Id, Number = p.Number, Part = p.Part, Status = p.Status })
                .ToList(),
            DecidesAbsences = decides,
            OpenPartBlocksFinalize = decides
                && siblings.Any(s => s.Status is RoundStatus.Draft or RoundStatus.Published),
            LaterPartScored = siblings.Any(s => s.Part > round.Part && s.Status == RoundStatus.Scored),
            JoinPrevious = Preview(RoundWeekPlanner.PlanJoinPrevious(season, round.Id)),
            Leave = Preview(RoundWeekPlanner.PlanLeave(season, round.Id)),
            Delete = Preview(deletion, deleteReplaysLeftovers),
        };
    }

    private static RoundWeekMoveDto Preview(RoundWeekPlan plan, bool alsoReplays = false) => plan.Allowed
        ? new RoundWeekMoveDto
        {
            Allowed = true,
            // A deleted round lands nowhere.
            TargetNumber = plan.TargetNumber > 0 ? plan.TargetNumber : null,
            TargetPart = plan.TargetNumber > 0 ? plan.TargetPart : null,
            RenumberedRounds = plan.Moves.Count,
            RequiresRecalculation = plan.RequiresReplay || alsoReplays,
        }
        : new RoundWeekMoveDto();

    /// <summary>
    /// Flávio-rule info for the group message: only from the season's configured
    /// <c>FlavioFromRound</c> on (default 16), with the historical leader(s) and
    /// their special deadline (once published).
    /// </summary>
    private async Task<RoundFlavioDto?> BuildFlavioAsync(Round round, CancellationToken ct)
    {
        var rules = await _config.GetRuleParamsAsync(round.SeasonId, ct);
        var tournamentType = await _db.Seasons.Where(s => s.Id == round.SeasonId)
            .Select(s => s.TournamentType).FirstAsync(ct);
        var applies = tournamentType == TournamentType.FifaWorldCup
            ? round.Matches.Any(m => TournamentRules.IsWorldCupFlavioPhase(m.Phase))
            : round.Number >= rules.FlavioFromRound;
        if (!applies) return null;

        var targets = tournamentType == TournamentType.FifaWorldCup
            ? (round.FlavioRuleTargetUserId is Guid target ? new[] { target } : Array.Empty<Guid>())
            : await FlavioLeaders.GetBeforeRoundAsync(_db, round.Id, ct);
        var leaderNames = await _db.Users.Where(u => targets.Contains(u.Id))
            .OrderBy(u => u.Name).Select(u => u.Name).ToListAsync(ct);

        var deadline = FlavioRuleService.TryCompute(round);
        return new RoundFlavioDto
        {
            Applies = true,
            LeaderNames = leaderNames,
            DeadlineUtc = deadline?.EffectiveDeadlineUtc,
            WindowHours = deadline?.WindowHours,
            DeadlineCappedByLock = deadline?.Conflict ?? false,
        };
    }

    // -----------------------------------------------------------------------
    // Round lifecycle
    // -----------------------------------------------------------------------
    public async Task<RoundDto> CreateAsync(CreateRoundRequest request, Guid actingUserId, CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);

        var seasonExists = await _db.Seasons.AnyAsync(s => s.Id == request.SeasonId && s.GroupId == groupId, ct);
        if (!seasonExists)
        {
            throw new NotFoundException("notFound.season");
        }

        var numberTaken = await _db.Rounds
            .AnyAsync(r => r.SeasonId == request.SeasonId && r.Number == request.Number, ct);
        if (numberTaken)
        {
            throw new BusinessRuleException("round.duplicateNumber");
        }

        var (startDate, endDate) = ValidatePeriod(request.StartDate, request.EndDate);

        var round = new Round
        {
            Id = Guid.NewGuid(),
            GroupId = groupId,
            SeasonId = request.SeasonId,
            Number = request.Number,
            Title = request.Title,
            StartDate = startDate,
            EndDate = endDate,
            Status = RoundStatus.Draft,
            CreatedByUserId = actingUserId,
            CreatedAt = DateTime.UtcNow,
        };

        _db.Rounds.Add(round);
        _audit.Add(actingUserId, "RoundCreated", nameof(Round), round.Id.ToString(),
            new { round.Number, round.Title, round.SeasonId });
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> UpdateAsync(Guid roundId, UpdateRoundRequest request, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status is RoundStatus.Locked or RoundStatus.Scored or RoundStatus.Cancelled)
        {
            throw new BusinessRuleException("round.cannotEditClosed");
        }

        // A part moves with its round played in parts, through join/leave: renumbering it
        // alone would split the parts or land on a number that is somebody else's.
        if (round.Part > 0 && request.Number != round.Number)
        {
            throw new BusinessRuleException("round.partNumberLocked");
        }

        if (request.Number != round.Number)
        {
            var numberTaken = await _db.Rounds
                .AnyAsync(r => r.SeasonId == round.SeasonId && r.Number == request.Number && r.Id != round.Id, ct);
            if (numberTaken)
            {
                throw new BusinessRuleException("round.duplicateNumber");
            }
        }

        var (startDate, endDate) = ValidatePeriod(request.StartDate, request.EndDate);

        round.Number = request.Number;
        round.Title = request.Title;
        round.StartDate = startDate;
        round.EndDate = endDate;

        _audit.Add(actingUserId, "RoundUpdated", nameof(Round), round.Id.ToString(),
            new { round.Number, round.Title, round.StartDate, round.EndDate });
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> PublishAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status != RoundStatus.Draft)
        {
            throw new BusinessRuleException("round.onlyDraftPublished");
        }

        if (round.Matches.Count == 0)
        {
            throw new BusinessRuleException("round.needsMatchToPublish");
        }

        round.FirstMatchStartsAt = round.Matches.Min(m => m.StartsAt);
        round.PublishedAt = DateTime.UtcNow;
        round.Status = RoundStatus.Published;

        // Regra Flávio: capture applicability and the target leader at publication
        // so a mid-round standings change does not move the target.
        var tournamentType = await _db.Seasons
            .Where(s => s.Id == round.SeasonId)
            .Select(s => s.TournamentType)
            .FirstAsync(ct);

        var rules = await _config.GetRuleParamsAsync(round.SeasonId, ct);
        round.FlavioRuleApplies = tournamentType == TournamentType.FifaWorldCup
            ? round.Matches.Any(m => TournamentRules.IsWorldCupFlavioPhase(m.Phase))
            : round.Number >= rules.FlavioFromRound;

        round.FlavioRuleTargetUserId = round.FlavioRuleApplies
            ? await _db.Standings
                .Where(s => s.SeasonId == round.SeasonId)
                .OrderByDescending(s => s.TotalPoints)
                .ThenBy(s => s.UserId)
                .Select(s => (Guid?)s.UserId)
                .FirstOrDefaultAsync(ct)
            : null;

        round.FlavioDeadlineUtc = round.FlavioRuleApplies
            ? FlavioRuleService.TryComputeEffectiveDeadline(round)
            : null;

        _audit.Add(actingUserId, "RoundPublished", nameof(Round), round.Id.ToString(),
            new { round.FirstMatchStartsAt, round.FlavioRuleApplies, round.FlavioRuleTargetUserId });
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> LockAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status != RoundStatus.Published)
        {
            throw new BusinessRuleException("round.onlyPublishedLocked");
        }

        round.LockedAt = DateTime.UtcNow;
        round.Status = RoundStatus.Locked;

        _audit.Add(actingUserId, "RoundLocked", nameof(Round), round.Id.ToString(),
            new { round.LockedAt });
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> CancelAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status == RoundStatus.Scored)
        {
            throw new BusinessRuleException("round.cannotCancelScored");
        }

        if (round.Status == RoundStatus.Cancelled)
        {
            throw new BusinessRuleException("round.alreadyCancelled");
        }

        round.Status = RoundStatus.Cancelled;

        _audit.Add(actingUserId, "RoundCancelled", nameof(Round), round.Id.ToString(), null);
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> ReopenAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status != RoundStatus.Scored)
        {
            throw new BusinessRuleException("round.onlyScoredReopened");
        }

        // Reopening only steps the round back to Locked; the existing scores and
        // standings stay untouched until the admin re-scores (idempotent re-score
        // clears this round's results and recomputes the standings).
        round.Status = RoundStatus.Locked;

        _audit.Add(actingUserId, "RoundReopened", nameof(Round), round.Id.ToString(), null);
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> UnlockAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status != RoundStatus.Locked)
        {
            throw new BusinessRuleException("round.onlyLockedUnlocked");
        }

        // Undo of an early/accidental lock: the round steps back to Published, so matches
        // become editable again and predictions reopen. The publication data stays frozen
        // (FirstMatchStartsAt and the Flavio target were captured at publication and must
        // not move), which means the general deadline still holds: past it, only the admin
        // can still register predictions, using the justified override.
        round.Status = RoundStatus.Published;
        round.LockedAt = null;

        _audit.Add(actingUserId, "RoundUnlocked", nameof(Round), round.Id.ToString(), null);
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    public async Task<RoundDto> RestoreAsync(Guid roundId, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        if (round.Status != RoundStatus.Cancelled)
        {
            throw new BusinessRuleException("round.onlyCancelledRestored");
        }

        // Undo of a cancellation. Cancelling touched nothing but the status, so the matches,
        // predictions and publication data (deadline, Flávio target) are all still there.
        var to = RoundLifecycle.RestoreTarget(round);
        round.Status = to;

        _audit.Add(actingUserId, "RoundRestored", nameof(Round), round.Id.ToString(), new { to = to.ToString() });
        await _db.SaveChangesAsync(ct);

        return await GetByIdAsync(round.Id, ct);
    }

    // -----------------------------------------------------------------------
    // Matches
    // -----------------------------------------------------------------------
    public async Task<MatchDto> AddMatchAsync(Guid roundId, CreateMatchRequest request, Guid actingUserId, CancellationToken ct)
    {
        var round = await LoadRoundWithMatches(roundId, ct);

        var usedOverride = EnsureMatchesEditable(round, request.OverrideLockJustification);

        var (competition, phase, startsAt) = ValidateMatchBasics(request);
        await ValidateCompetitionAndPhaseAsync(round.SeasonId, competition, phase, ct);
        await ValidateTeams(request.HomeTeamId, request.AwayTeamId, ct);
        ValidateManualMultiplier(request.ManualMultiplierOverride, request.ManualMultiplierJustification);
        ValidateLeagueOneLimit(round, competition, request.ManualMultiplierOverride, request.ManualMultiplierJustification, excludeMatchId: null);
        await EnsureNotInSeasonAsync(round.SeasonId, competition, phase, request.HomeTeamId, request.AwayTeamId, exceptMatchId: null, ct);

        var match = new RoundMatch
        {
            Id = Guid.NewGuid(),
            RoundId = round.Id,
            Competition = competition,
            Phase = phase,
            CompetitionMatchday = request.CompetitionMatchday,
            HomeTeamId = request.HomeTeamId,
            AwayTeamId = request.AwayTeamId,
            StartsAt = startsAt,
            Order = request.Order,
            ManualMultiplierOverride = request.ManualMultiplierOverride,
            ManualMultiplierJustification = request.ManualMultiplierJustification,
            CreatedAt = DateTime.UtcNow,
        };

        round.Matches.Add(match);
        // Add explicitly so EF tracks it as Added (a client-set Guid key on a
        // navigation-only add would otherwise be inferred as Modified).
        _db.RoundMatches.Add(match);
        RecalculateFirstMatch(round);

        _audit.Add(actingUserId, "MatchAdded", nameof(RoundMatch), match.Id.ToString(),
            new { round = round.Id, competition, phase, request.HomeTeamId, request.AwayTeamId, startsAt, overrideLock = usedOverride });
        await _db.SaveChangesAsync(ct);

        return await GetMatchDto(match.Id, ct);
    }

    public async Task<MatchDto> UpdateMatchAsync(Guid matchId, UpdateMatchRequest request, Guid actingUserId, CancellationToken ct)
    {
        var (round, match) = await LoadMatchWithRound(matchId, ct);

        var usedOverride = EnsureMatchesEditable(round, request.OverrideLockJustification);

        var (competition, phase, startsAt) = ValidateMatchBasics(request);
        await ValidateCompetitionAndPhaseAsync(
            round.SeasonId, competition, phase, ct, wasAlreadyFaCup: match.Competition == Competition.FACup);
        await ValidateTeams(request.HomeTeamId, request.AwayTeamId, ct);
        ValidateManualMultiplier(request.ManualMultiplierOverride, request.ManualMultiplierJustification);
        ValidateLeagueOneLimit(round, competition, request.ManualMultiplierOverride, request.ManualMultiplierJustification, excludeMatchId: match.Id);
        // Only a change of who plays what is checked: editing the multiplier of a match must keep
        // working even when an older duplicate predates the rule.
        if (match.Competition != competition || match.Phase != phase ||
            match.HomeTeamId != request.HomeTeamId || match.AwayTeamId != request.AwayTeamId)
        {
            await EnsureNotInSeasonAsync(round.SeasonId, competition, phase, request.HomeTeamId, request.AwayTeamId, exceptMatchId: match.Id, ct);
        }

        match.Competition = competition;
        match.Phase = phase;
        match.CompetitionMatchday = request.CompetitionMatchday;
        match.HomeTeamId = request.HomeTeamId;
        match.AwayTeamId = request.AwayTeamId;
        match.StartsAt = startsAt;
        match.Order = request.Order;
        match.ManualMultiplierOverride = request.ManualMultiplierOverride;
        match.ManualMultiplierJustification = request.ManualMultiplierJustification;

        RecalculateFirstMatch(round);

        _audit.Add(actingUserId, "MatchUpdated", nameof(RoundMatch), match.Id.ToString(),
            new { round = round.Id, competition, phase, startsAt, overrideLock = usedOverride });
        await _db.SaveChangesAsync(ct);

        return await GetMatchDto(match.Id, ct);
    }

    /// <summary>
    /// Sets (or clears) only the competition's own round of a match. Unlike a full edit it is
    /// allowed in any round status, with no lock justification: the number is informational —
    /// nothing scores, locks or multiplies on it — and the rounds already scored are exactly the
    /// ones whose matches predate the field.
    /// </summary>
    public async Task<MatchDto> SetCompetitionMatchdayAsync(
        Guid matchId, SetCompetitionMatchdayRequest request, Guid actingUserId, CancellationToken ct)
    {
        var (_, match) = await LoadMatchWithRound(matchId, ct);

        if (match.CompetitionMatchday != request.CompetitionMatchday)
        {
            _audit.Add(actingUserId, "MatchCompetitionMatchdaySet", nameof(RoundMatch), match.Id.ToString(),
                new { from = match.CompetitionMatchday, to = request.CompetitionMatchday });
            match.CompetitionMatchday = request.CompetitionMatchday;
            await _db.SaveChangesAsync(ct);
        }

        return await GetMatchDto(match.Id, ct);
    }

    public async Task DeleteMatchAsync(Guid matchId, string? overrideLockJustification, Guid actingUserId, CancellationToken ct)
    {
        var (round, match) = await LoadMatchWithRound(matchId, ct);

        var usedOverride = EnsureMatchesEditable(round, overrideLockJustification);

        round.Matches.Remove(match);
        _db.RoundMatches.Remove(match);
        RecalculateFirstMatch(round);

        _audit.Add(actingUserId, "MatchRemoved", nameof(RoundMatch), match.Id.ToString(),
            new { round = round.Id, overrideLock = usedOverride });
        await _db.SaveChangesAsync(ct);
    }

    // -----------------------------------------------------------------------
    // Validation helpers
    // -----------------------------------------------------------------------

    /// <summary>
    /// Blocks match edits on Locked/Scored/Cancelled rounds unless an admin
    /// override justification is provided. Returns true when override was used.
    /// </summary>
    private static bool EnsureMatchesEditable(Round round, string? overrideJustification)
    {
        var isClosed = round.Status is RoundStatus.Locked or RoundStatus.Scored or RoundStatus.Cancelled;
        if (!isClosed)
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(overrideJustification))
        {
            throw new BusinessRuleException("round.cannotEditMatchClosedNoJustification");
        }

        return true;
    }

    private static (Competition Competition, MatchPhase Phase, DateTime StartsAt) ValidateMatchBasics(CreateMatchRequest request)
    {
        if (request.Competition is null)
        {
            throw new BusinessRuleException("match.competitionRequired");
        }

        if (request.Phase is null)
        {
            throw new BusinessRuleException("match.phaseRequired");
        }

        if (request.StartsAt is null)
        {
            throw new BusinessRuleException("match.dateRequired");
        }

        if (request.HomeTeamId == request.AwayTeamId)
        {
            throw new BusinessRuleException("match.sameTeam");
        }

        return (request.Competition.Value, request.Phase.Value, ToUtc(request.StartsAt.Value));
    }

    /// <summary>
    /// Rejects competitions/phases that do not belong to the season's certame type (e.g. a
    /// Premier League match in a FIFA World Cup season, or vice-versa), and the FA Cup when
    /// the season has it turned off. <paramref name="wasAlreadyFaCup"/> exempts a match that
    /// is already an FA Cup one: turning the toggle off stops new FA Cup matches, it does not
    /// freeze the matches already in the round (a kickoff still needs fixing).
    /// </summary>
    private async Task ValidateCompetitionAndPhaseAsync(
        Guid seasonId, Competition competition, MatchPhase phase, CancellationToken ct, bool wasAlreadyFaCup = false)
    {
        var season = await _db.Seasons
            .Where(s => s.Id == seasonId)
            .Select(s => new { s.TournamentType, s.FaCupEnabled })
            .FirstAsync(ct);

        if (!TournamentRules.IsCompetitionAllowed(season.TournamentType, competition))
        {
            throw new BusinessRuleException("tournament.competitionNotAllowed");
        }

        if (competition == Competition.FACup && !season.FaCupEnabled && !wasAlreadyFaCup)
        {
            throw new BusinessRuleException("season.faCupDisabled");
        }

        if (!TournamentRules.IsPhaseAllowed(season.TournamentType, phase))
        {
            throw new BusinessRuleException("tournament.phaseNotAllowed");
        }
    }

    private async Task ValidateTeams(Guid homeTeamId, Guid awayTeamId, CancellationToken ct)
    {
        var found = await _db.Teams
            .CountAsync(t => t.Id == homeTeamId || t.Id == awayTeamId, ct);

        // Both ids are distinct at this point, so a valid pair returns 2.
        if (found < 2)
        {
            throw new NotFoundException("notFound.team");
        }
    }

    /// <summary>
    /// Normalizes the round window to UTC and enforces EndDate &gt;= StartDate.
    /// Both are optional (legacy rounds), but if one is given the other is required.
    /// </summary>
    private static (DateTime? Start, DateTime? End) ValidatePeriod(DateTime? start, DateTime? end)
    {
        if (start is null && end is null)
        {
            return (null, null);
        }

        if (start is null || end is null)
        {
            throw new BusinessRuleException("round.startEndRequired");
        }

        var utcStart = ToUtc(start.Value);
        var utcEnd = ToUtc(end.Value);

        if (utcEnd < utcStart)
        {
            throw new BusinessRuleException("fixtures.endBeforeStart");
        }

        return (utcStart, utcEnd);
    }

    private static void ValidateManualMultiplier(int? manualOverride, string? justification)
    {
        if (manualOverride.HasValue && string.IsNullOrWhiteSpace(justification))
        {
            throw new BusinessRuleException("match.multiplierJustificationRequired");
        }
    }

    private static void ValidateLeagueOneLimit(
        Round round,
        Competition competition,
        int? manualOverride,
        string? justification,
        Guid? excludeMatchId)
    {
        if (competition != Competition.LeagueOne)
        {
            return;
        }

        var otherLeagueOneCount = round.Matches
            .Count(m => m.Competition == Competition.LeagueOne && m.Id != excludeMatchId);

        if (otherLeagueOneCount >= 1)
        {
            var hasJustifiedOverride = manualOverride.HasValue && !string.IsNullOrWhiteSpace(justification);
            if (!hasJustifiedOverride)
            {
                throw new BusinessRuleException("match.leagueOneSingle");
            }
        }
    }

    private static void RecalculateFirstMatch(Round round)
    {
        // Only meaningful once the round is published (the prediction deadline).
        if (round.Status == RoundStatus.Published)
        {
            round.FirstMatchStartsAt = round.Matches.Count > 0
                ? round.Matches.Min(m => m.StartsAt)
                : null;
        }
    }

    // -----------------------------------------------------------------------
    // Loading / mapping helpers
    // -----------------------------------------------------------------------
    /// <summary>One real match, one round per season (see <see cref="SeasonMatchIndex"/>).</summary>
    private async Task EnsureNotInSeasonAsync(
        Guid seasonId, Competition competition, MatchPhase phase, Guid homeTeamId, Guid awayTeamId,
        Guid? exceptMatchId, CancellationToken ct)
    {
        var index = await SeasonMatchIndex.LoadAsync(_db, seasonId, ct);
        if (index.Find(competition, phase, homeTeamId, awayTeamId, exceptMatchId) is not null)
        {
            throw new BusinessRuleException("match.alreadyInSeason");
        }
    }

    private async Task<Round> LoadRoundWithMatches(Guid roundId, CancellationToken ct)
    {
        var groupId = await _current.GetGroupIdAsync(ct);
        return await _db.Rounds
            .Include(r => r.Matches)
            .FirstOrDefaultAsync(r => r.Id == roundId && r.GroupId == groupId, ct)
            ?? throw new NotFoundException("notFound.round");
    }

    private async Task<(Round Round, RoundMatch Match)> LoadMatchWithRound(Guid matchId, CancellationToken ct)
    {
        var match = await _db.RoundMatches.FirstOrDefaultAsync(m => m.Id == matchId, ct)
            ?? throw new NotFoundException("notFound.match");

        var round = await LoadRoundWithMatches(match.RoundId, ct);
        var tracked = round.Matches.First(m => m.Id == matchId);
        return (round, tracked);
    }

    private async Task<MatchDto> GetMatchDto(Guid matchId, CancellationToken ct)
    {
        var match = await _db.RoundMatches
            .Include(m => m.HomeTeam)
            .Include(m => m.AwayTeam)
            .FirstAsync(m => m.Id == matchId, ct);

        return MapMatch(match);
    }

    private static RoundDto MapRound(Round round) => new()
    {
        Id = round.Id,
        SeasonId = round.SeasonId,
        Number = round.Number,
        Part = round.Part,
        Title = round.Title,
        StartDate = round.StartDate,
        EndDate = round.EndDate,
        Status = round.Status,
        FirstMatchStartsAt = round.FirstMatchStartsAt,
        PublishedAt = round.PublishedAt,
        LockedAt = round.LockedAt,
        MirrorPublishedAt = round.MirrorPublishedAt,
        CreatedAt = round.CreatedAt,
        RestoreStatus = round.Status == RoundStatus.Cancelled ? RoundLifecycle.RestoreTarget(round) : null,
        Matches = round.Matches
            .OrderBy(m => m.Order)
            .ThenBy(m => m.StartsAt)
            .Select(MapMatch)
            .ToList(),
    };

    private static MatchDto MapMatch(RoundMatch m) => new()
    {
        Id = m.Id,
        RoundId = m.RoundId,
        Competition = m.Competition,
        Phase = m.Phase,
        CompetitionMatchday = m.CompetitionMatchday,
        HomeTeamId = m.HomeTeamId,
        HomeTeamName = m.HomeTeam?.Name ?? string.Empty,
        AwayTeamId = m.AwayTeamId,
        AwayTeamName = m.AwayTeam?.Name ?? string.Empty,
        StartsAt = m.StartsAt,
        Order = m.Order,
        HomeScore = m.HomeScore,
        AwayScore = m.AwayScore,
        IsFinished = m.IsFinished,
        Status = m.Status,
        LastResultUpdatedAt = m.LastResultUpdatedAt,
        ManualMultiplierOverride = m.ManualMultiplierOverride,
        ManualMultiplierJustification = m.ManualMultiplierJustification,
    };

    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
    };
}
