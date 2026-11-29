using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Palpitao.Application.Absences;
using Palpitao.Application.Audit;
using Palpitao.Application.Predictions;
using Palpitao.Application.Rounds;
using Palpitao.Domain.Entities;
using Palpitao.Domain.Enums;
using Palpitao.Infrastructure.Persistence;
using Palpitao.Infrastructure.Persistence.Seed;
using Palpitao.UnitTests.TestSupport;

namespace Palpitao.UnitTests.Standings;

/// <summary>
/// The temporary standings list the whole active roster, so someone who has not predicted shows
/// up on zero and — once predictions have closed — carries the "will be absent" flag.
/// </summary>
public class TemporaryStandingsServiceTests
{
    private static readonly Guid SeasonId = Guid.Parse("33333333-3333-3333-3333-333333333301");
    private static readonly Guid Admin = SeedIds.AdminUser;
    private static readonly CancellationToken Ct = CancellationToken.None;

    private static AppDbContext CreateContext()
    {
        var db = TestDatabase.Create();
        db.Seasons.Add(new Season
        {
            Id = SeasonId,
            Name = "England 2025/2026",
            StartDate = new DateOnly(2025, 8, 1),
            EndDate = new DateOnly(2026, 5, 31),
            IsActive = true,
            CreatedAt = DateTime.UtcNow,
        });
        db.SaveChanges();
        return db;
    }

    private static Guid CreateParticipant(AppDbContext db, string name, bool isActive = true)
    {
        var id = Guid.NewGuid();
        db.Users.Add(new User
        {
            Id = id,
            Name = name,
            Email = $"user-{id}@palpitao.local",
            PasswordHash = "x",
            Role = UserRole.Participant,
            IsActive = true,
            CreatedAt = DateTime.UtcNow,
        });
        TestSeed.AddDefaultGroupMembership(db, id, isActive: isActive);
        db.SaveChanges();
        return id;
    }

    private static async Task<RoundDto> PublishedRound(AppDbContext db, DateTime firstKickoff)
    {
        var rounds = new RoundService(db, new AuditService(db), new FakeCurrentGroupService(), TestServices.ScoringConfig(db));
        var round = await rounds.CreateAsync(new CreateRoundRequest { SeasonId = SeasonId, Number = 1 }, Admin, Ct);
        await rounds.AddMatchAsync(round.Id, new CreateMatchRequest
        {
            Competition = Competition.Championship,
            Phase = MatchPhase.Regular,
            HomeTeamId = SeedIds.Arsenal,
            AwayTeamId = SeedIds.Chelsea,
            StartsAt = firstKickoff,
        }, Admin, Ct);
        return await rounds.PublishAsync(round.Id, Admin, Ct);
    }

    /// <summary>An open round: predictions can still be saved (kickoff is ahead).</summary>
    private static Task<RoundDto> OpenRound(AppDbContext db) => PublishedRound(db, DateTime.UtcNow.AddHours(3));

    /// <summary>
    /// Kicks the round off: moves the match into the past (so the general prediction deadline
    /// has passed) and puts it live with a 1-0. Call it <b>after</b> saving any predictions —
    /// PredictionsService rejects a save once the deadline is behind us.
    /// </summary>
    private static async Task GoLive(AppDbContext db, RoundDto round)
    {
        var started = DateTime.UtcNow.AddHours(-2);
        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == round.Id, Ct);
        match.StartsAt = started;
        match.Status = MatchStatus.InProgress;
        match.HomeScore = 1;
        match.AwayScore = 0;
        match.LastResultUpdatedAt = DateTime.UtcNow;
        // Drives Round.PredictionDeadlineUtc, which is what the absent flag is gated on.
        (await db.Rounds.FirstAsync(r => r.Id == round.Id, Ct)).FirstMatchStartsAt = started;
        await db.SaveChangesAsync(Ct);
    }

    private static async Task Predict(AppDbContext db, RoundDto round, Guid user, int home, int away)
    {
        var predictions = new PredictionsService(db, new AuditService(db), new FakeCurrentGroupService(), NullLogger<PredictionsService>.Instance);
        await predictions.SavePredictionsAsync(round.Id, user, new SavePredictionsRequest
        {
            Predictions = round.Matches.Select(m => new PredictionItemRequest
            {
                RoundMatchId = m.Id,
                PredictedHomeScore = home,
                PredictedAwayScore = away,
            }).ToList(),
        }, false, Ct);
    }

    // -----------------------------------------------------------------------

    [Fact]
    public async Task Participant_without_predictions_is_listed_on_zero_and_flagged_absent()
    {
        using var db = CreateContext();
        var predictor = CreateParticipant(db, "Diego");
        var silent = CreateParticipant(db, "Caio Nunes");
        var round = await OpenRound(db);
        await Predict(db, round, predictor, 1, 0);
        await GoLive(db, round);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        // Before this change the silent participant was missing from the list entirely.
        var row = Assert.Single(result.Standings, s => s.UserId == silent);
        Assert.Equal(0, row.RoundTemporaryPoints);
        Assert.True(row.WillBeAbsent);
        Assert.False(Assert.Single(result.Standings, s => s.UserId == predictor).WillBeAbsent);
    }

    [Fact]
    public async Task Nobody_is_flagged_while_predictions_are_still_open()
    {
        using var db = CreateContext();
        var silent = CreateParticipant(db, "Caio Nunes");
        // Kickoff still ahead: the deadline has not passed, so they can still submit.
        var round = await PublishedRound(db, DateTime.UtcNow.AddHours(3));
        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == round.Id, Ct);
        match.Status = MatchStatus.Finished;
        match.HomeScore = 2;
        match.AwayScore = 1;
        match.IsFinished = true;
        await db.SaveChangesAsync(Ct);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        var row = Assert.Single(result.Standings, s => s.UserId == silent);
        Assert.Equal(0, row.RoundTemporaryPoints);
        Assert.False(row.WillBeAbsent);
    }

    [Fact]
    public async Task Participant_excused_by_an_override_is_listed_but_not_flagged()
    {
        using var db = CreateContext();
        var silent = CreateParticipant(db, "Caio Nunes");
        var round = await OpenRound(db);
        await GoLive(db, round);

        await TestServices.Absences(db).ApplyOverrideAsync(round.Id, new AbsenceOverrideRequest
        {
            UserId = silent,
            IsAbsent = false,
            Justification = "Problema técnico comprovado.",
        }, Admin, Ct);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        Assert.False(Assert.Single(result.Standings, s => s.UserId == silent).WillBeAbsent);
    }

    [Fact]
    public async Task Override_flags_a_participant_who_predicted_without_zeroing_their_points()
    {
        using var db = CreateContext();
        var user = CreateParticipant(db, "Diego");
        var round = await OpenRound(db);
        await Predict(db, round, user, 1, 0); // exact hit on the live 1-0
        await GoLive(db, round);

        await TestServices.Absences(db).ApplyOverrideAsync(round.Id, new AbsenceOverrideRequest
        {
            UserId = user,
            IsAbsent = true,
            Justification = "Ativado depois do fechamento da rodada.",
        }, Admin, Ct);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        // Flagging is an annotation: the temporary standings still never apply the absence.
        var row = Assert.Single(result.Standings, s => s.UserId == user);
        Assert.True(row.WillBeAbsent);
        Assert.True(row.RoundTemporaryPoints > 0);
    }

    [Fact]
    public async Task Inactive_participants_stay_out_of_the_list()
    {
        using var db = CreateContext();
        var active = CreateParticipant(db, "Diego");
        var inactive = CreateParticipant(db, "Fora", isActive: false);
        var round = await OpenRound(db);
        await Predict(db, round, active, 1, 0);
        await GoLive(db, round);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        Assert.DoesNotContain(result.Standings, s => s.UserId == inactive);
    }

    [Fact]
    public async Task An_absentee_ranks_below_a_present_participant_on_the_same_points()
    {
        using var db = CreateContext();
        // "Ana" sorts before "Zeca" by name, so only the absent flag can put her last.
        var absent = CreateParticipant(db, "Ana");
        var present = CreateParticipant(db, "Zeca");
        var round = await OpenRound(db);
        await Predict(db, round, present, 5, 5); // wrong on every column -> 0 points too
        await GoLive(db, round);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        Assert.Equal(0, Assert.Single(result.Standings, s => s.UserId == present).RoundTemporaryPoints);
        Assert.Equal(new[] { present, absent }, result.Standings.Select(s => s.UserId));
    }

    private static void SeedOfficialTotal(AppDbContext db, Guid user, int totalPoints, int position)
    {
        db.Standings.Add(new Standing
        {
            Id = Guid.NewGuid(),
            SeasonId = SeasonId,
            UserId = user,
            TotalPoints = totalPoints,
            Position = position,
        });
        db.SaveChanges();
    }

    /// <summary>
    /// Leader on 100, Edson one point behind, a newcomer on zero. Edson and the newcomer hit the
    /// live 1-0, the leader misses it.
    /// </summary>
    private static async Task<(RoundDto Round, Guid Leader, Guid Edson, Guid Newcomer)> EdsonOvertakesTheLeader(
        AppDbContext db)
    {
        var leader = CreateParticipant(db, "Líder");
        var edson = CreateParticipant(db, "Edson");
        var newcomer = CreateParticipant(db, "Novato");
        SeedOfficialTotal(db, leader, 100, 1);
        SeedOfficialTotal(db, edson, 99, 2);
        var round = await OpenRound(db);
        await Predict(db, round, leader, 5, 5);
        await Predict(db, round, edson, 1, 0);
        await Predict(db, round, newcomer, 1, 0);
        await GoLive(db, round);
        return (round, leader, edson, newcomer);
    }

    [Fact]
    public async Task Ranks_by_projected_total_not_by_round_points()
    {
        using var db = CreateContext();
        var (round, leader, edson, newcomer) = await EdsonOvertakesTheLeader(db);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        // The newcomer out-scores the leader in the round, but stays below on the season total.
        var byId = result.Standings.ToDictionary(s => s.UserId);
        Assert.True(byId[newcomer].RoundTemporaryPoints > byId[leader].RoundTemporaryPoints);
        Assert.True(byId[edson].ProjectedTotalPoints > byId[leader].ProjectedTotalPoints);
        Assert.Equal(new[] { edson, leader, newcomer }, result.Standings.Select(s => s.UserId));
        Assert.Equal(new[] { 1, 2, 3 }, result.Standings.Select(s => s.Position));
    }

    [Fact]
    public async Task Current_position_is_the_official_ranking_of_the_same_roster()
    {
        using var db = CreateContext();
        var (round, leader, edson, newcomer) = await EdsonOvertakesTheLeader(db);

        var result = await TestServices.TemporaryStandings(db).GetTemporaryStandingsAsync(round.Id, Ct);

        var byId = result.Standings.ToDictionary(s => s.UserId);
        Assert.Equal((2, 1), (byId[edson].CurrentPosition, byId[edson].Position));
        Assert.Equal((1, 2), (byId[leader].CurrentPosition, byId[leader].Position));
        Assert.Equal((3, 3), (byId[newcomer].CurrentPosition, byId[newcomer].Position));
    }
}
