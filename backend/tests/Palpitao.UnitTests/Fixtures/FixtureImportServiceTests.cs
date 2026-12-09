using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Palpitao.Application.Audit;
using Palpitao.Application.Common.Exceptions;
using Palpitao.Application.Fixtures;
using Palpitao.Application.Scoring;
using Palpitao.Domain.Common;
using Palpitao.Domain.Entities;
using Palpitao.Domain.Enums;
using Palpitao.Domain.Scoring;
using Palpitao.Infrastructure.Persistence;
using Palpitao.Infrastructure.Persistence.Seed;
using Palpitao.UnitTests.TestSupport;

namespace Palpitao.UnitTests.Fixtures;

public class FixtureImportServiceTests
{
    private static readonly Guid SeasonId = Guid.Parse("33333333-3333-3333-3333-333333333301");
    private static readonly Guid Admin = SeedIds.AdminUser;
    private static readonly CancellationToken Ct = CancellationToken.None;

    // --- Fake provider -----------------------------------------------------
    private sealed class FakeFixtureProvider : IFixtureProvider
    {
        public List<FixtureCandidateDto> Fixtures { get; set; } = new();
        public Exception? ThrowOnSearch { get; set; }
        public string SourceName => "FakeSource";

        /// <summary>The competition list of each search, so tests can assert what was asked for.</summary>
        public List<IReadOnlyList<Competition>> Searches { get; } = new();

        public Task<IReadOnlyList<FixtureCandidateDto>> SearchFixturesAsync(
            DateTime startDate, DateTime endDate,
            IReadOnlyList<Competition> competitions, CancellationToken cancellationToken)
        {
            Searches.Add(competitions);
            if (ThrowOnSearch is not null)
            {
                throw ThrowOnSearch;
            }

            IReadOnlyList<FixtureCandidateDto> result = Fixtures
                .Where(f => competitions.Contains(f.Competition))
                .ToList();
            return Task.FromResult(result);
        }
    }

    private static AppDbContext CreateContext()
    {
        var connection = new SqliteConnection("DataSource=:memory:");
        connection.Open();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        var db = new AppDbContext(options);
        db.Database.EnsureCreated();
        DevelopmentAdmin.SeedIfNoUsers(db);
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

    private static FixtureImportService CreateService(
        AppDbContext db, FakeFixtureProvider provider, bool enabled = true)
    {
        var options = Options.Create(new FixtureOptions { EnableExternalFixtureImport = enabled });
        var audit = new AuditService(db);
        var current = new FakeCurrentGroupService();
        var scoringConfig = new SeasonScoringConfigService(db, audit, current);
        return new FixtureImportService(db, provider, new ScoringService(), scoringConfig, audit, current, options);
    }

    /// <summary>Turns the FA Cup off for the seeded season.</summary>
    private static void DisableFaCup(AppDbContext db)
    {
        db.Seasons.Single(s => s.Id == SeasonId).FaCupEnabled = false;
        db.SaveChanges();
    }

    private static Guid CreateDraftRound(AppDbContext db, int number = 1)
    {
        var id = Guid.NewGuid();
        db.Rounds.Add(new Round
        {
            Id = id,
            SeasonId = SeasonId,
            Number = number,
            Status = RoundStatus.Draft,
            CreatedByUserId = Admin,
            CreatedAt = DateTime.UtcNow,
        });
        db.SaveChanges();
        return id;
    }

    private static FixtureCandidateDto Fixture(
        string home, string away, DateTime startsAt,
        Competition competition = Competition.PremierLeague,
        MatchPhase phase = MatchPhase.Regular,
        string externalId = "ext-1")
        => new()
        {
            ExternalId = externalId,
            Competition = competition,
            Phase = phase,
            HomeTeamName = home,
            AwayTeamName = away,
            StartsAt = startsAt,
            Source = "FakeSource",
        };

    private static ImportFixtureItem ToImport(FixtureCandidateDto c) => new()
    {
        ExternalId = c.ExternalId,
        Competition = c.Competition,
        Phase = c.Phase,
        HomeTeamName = c.HomeTeamName,
        AwayTeamName = c.AwayTeamName,
        StartsAt = c.StartsAt,
        Source = c.Source,
    };

    // -----------------------------------------------------------------------
    // Search
    // -----------------------------------------------------------------------
    [Fact]
    public async Task Search_rejects_end_before_start()
    {
        using var db = CreateContext();
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.SearchAsync(
            new SearchFixturesRequest
            {
                StartDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
                EndDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            }, Admin, Ct));

        Assert.Equal("fixtures.endBeforeStart", ex.Key);
    }

    [Fact]
    public async Task Search_returns_normalized_candidates_with_multiplier()
    {
        using var db = CreateContext();
        var provider = new FakeFixtureProvider
        {
            Fixtures =
            {
                Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)),
                Fixture("Luton", "Reading", new DateTime(2026, 8, 16, 15, 0, 0, DateTimeKind.Utc), Competition.LeagueOne),
            },
        };
        var service = CreateService(db, provider);

        var response = await service.SearchAsync(new SearchFixturesRequest
        {
            StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
        }, Admin, Ct);

        Assert.Equal("FakeSource", response.Source);
        Assert.Equal(2, response.Fixtures.Count);

        var derby = response.Fixtures.Single(f => f.HomeTeamName == "Arsenal");
        Assert.True(derby.IsClassicMatch);
        Assert.Equal(2, derby.SuggestedMultiplier); // PL Big Seven derby

        var leagueOne = response.Fixtures.Single(f => f.Competition == Competition.LeagueOne);
        Assert.Equal(2, leagueOne.SuggestedMultiplier); // League One always x2
        Assert.False(leagueOne.IsClassicMatch);
    }

    [Fact]
    public async Task Search_flags_the_championship_derby_as_a_classic()
    {
        using var db = CreateContext();
        var provider = new FakeFixtureProvider
        {
            Fixtures =
            {
                Fixture("Millwall", "West Ham United",
                    new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), Competition.Championship),
                // Same two classic teams, but one from each group: not a classic.
                Fixture("West Ham United", "Arsenal",
                    new DateTime(2026, 8, 16, 13, 30, 0, DateTimeKind.Utc), Competition.FACup),
            },
        };
        var service = CreateService(db, provider);

        var response = await service.SearchAsync(new SearchFixturesRequest
        {
            StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
        }, Admin, Ct);

        var derby = response.Fixtures.Single(f => f.Competition == Competition.Championship);
        Assert.True(derby.IsClassicMatch);
        Assert.Equal(2, derby.SuggestedMultiplier);

        var crossGroup = response.Fixtures.Single(f => f.Competition == Competition.FACup);
        Assert.False(crossGroup.IsClassicMatch);
        Assert.Equal(1, crossGroup.SuggestedMultiplier);
    }

    [Fact]
    public async Task Search_normal_match_suggests_multiplier_one()
    {
        using var db = CreateContext();
        var provider = new FakeFixtureProvider
        {
            Fixtures = { Fixture("Arsenal", "Brentford", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)) },
        };
        var service = CreateService(db, provider);

        var response = await service.SearchAsync(new SearchFixturesRequest
        {
            StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
        }, Admin, Ct);

        Assert.Equal(1, response.Fixtures.Single().SuggestedMultiplier);
    }

    [Fact]
    public async Task Search_disabled_throws()
    {
        using var db = CreateContext();
        var service = CreateService(db, new FakeFixtureProvider(), enabled: false);

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.SearchAsync(
            new SearchFixturesRequest
            {
                StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
                EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
            }, Admin, Ct));

        Assert.Equal("fixtures.importDisabled", ex.Key);
    }

    [Fact]
    public async Task Search_flags_fixtures_already_in_round()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var provider = new FakeFixtureProvider
        {
            Fixtures = { Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)) },
        };
        var service = CreateService(db, provider);

        // Import once.
        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures = provider.Fixtures.Select(ToImport).ToList(),
        }, Admin, Ct);

        var response = await service.SearchAsync(new SearchFixturesRequest
        {
            StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
            RoundId = roundId,
        }, Admin, Ct);

        Assert.True(response.Fixtures.Single().IsAlreadyAddedToRound);
    }

    // --- Season scoping ----------------------------------------------------
    private static SearchFixturesRequest SearchWindow(Guid? seasonId = null, Guid? roundId = null) => new()
    {
        StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
        EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
        SeasonId = seasonId,
        RoundId = roundId,
    };

    private static FakeFixtureProvider EnglandAndCupProvider() => new()
    {
        Fixtures =
        {
            Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)),
            Fixture("Luton", "Reading", new DateTime(2026, 8, 16, 15, 0, 0, DateTimeKind.Utc),
                Competition.FACup, externalId: "ext-cup"),
            Fixture("Brazil", "Japan", new DateTime(2026, 8, 16, 18, 0, 0, DateTimeKind.Utc),
                Competition.FifaWorldCup, MatchPhase.WorldCupGroupStage, "ext-wc"),
        },
    };

    [Fact]
    public async Task Search_with_a_season_excludes_the_fa_cup_when_it_is_disabled()
    {
        using var db = CreateContext();
        DisableFaCup(db);
        var provider = EnglandAndCupProvider();
        var service = CreateService(db, provider);

        var response = await service.SearchAsync(SearchWindow(seasonId: SeasonId), Admin, Ct);

        Assert.DoesNotContain(response.Fixtures, f => f.Competition == Competition.FACup);
        Assert.DoesNotContain(Competition.FACup, provider.Searches.Single());
    }

    [Fact]
    public async Task Search_with_a_round_excludes_the_fa_cup_when_it_is_disabled()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        DisableFaCup(db);
        var provider = EnglandAndCupProvider();
        var service = CreateService(db, provider);

        var response = await service.SearchAsync(SearchWindow(roundId: roundId), Admin, Ct);

        Assert.DoesNotContain(response.Fixtures, f => f.Competition == Competition.FACup);
    }

    [Fact]
    public async Task Search_with_a_season_keeps_the_fa_cup_while_it_is_enabled()
    {
        using var db = CreateContext();
        var service = CreateService(db, EnglandAndCupProvider());

        var response = await service.SearchAsync(SearchWindow(seasonId: SeasonId), Admin, Ct);

        Assert.Contains(response.Fixtures, f => f.Competition == Competition.FACup);
    }

    [Fact]
    public async Task Search_with_a_season_drops_the_other_certames_competitions()
    {
        using var db = CreateContext();
        var service = CreateService(db, EnglandAndCupProvider());

        var response = await service.SearchAsync(SearchWindow(seasonId: SeasonId), Admin, Ct);

        // An England season never asks the provider for the World Cup.
        Assert.DoesNotContain(response.Fixtures, f => f.Competition == Competition.FifaWorldCup);
    }

    [Fact]
    public async Task Search_without_a_season_keeps_every_competition()
    {
        using var db = CreateContext();
        DisableFaCup(db);
        var service = CreateService(db, EnglandAndCupProvider());

        var response = await service.SearchAsync(SearchWindow(), Admin, Ct);

        Assert.Equal(3, response.Fixtures.Count);
    }

    [Fact]
    public async Task Search_for_the_fa_cup_alone_returns_nothing_without_calling_the_provider()
    {
        using var db = CreateContext();
        DisableFaCup(db);
        var provider = EnglandAndCupProvider();
        var service = CreateService(db, provider);

        var request = SearchWindow(seasonId: SeasonId);
        request.Competitions.Add(Competition.FACup);
        var response = await service.SearchAsync(request, Admin, Ct);

        // An empty competition list means "all of them" to the providers, so the search
        // must stop here instead of reopening everything.
        Assert.Empty(response.Fixtures);
        Assert.Empty(provider.Searches);
    }

    [Fact]
    public async Task Search_with_an_unknown_season_is_not_found()
    {
        using var db = CreateContext();
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<NotFoundException>(() =>
            service.SearchAsync(SearchWindow(seasonId: Guid.NewGuid()), Admin, Ct));

        Assert.Equal("notFound.season", ex.Key);
    }

    [Fact]
    public async Task Search_failure_is_audited_and_rethrown()
    {
        using var db = CreateContext();
        var provider = new FakeFixtureProvider { ThrowOnSearch = new BusinessRuleException("fixtures.fetchFailed") };
        var service = CreateService(db, provider);

        await Assert.ThrowsAsync<BusinessRuleException>(() => service.SearchAsync(new SearchFixturesRequest
        {
            StartDate = new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc),
            EndDate = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc),
        }, Admin, Ct));

        Assert.Contains(db.AuditLogs, a => a.Action == "FixtureSearchFailed");
    }

    // -----------------------------------------------------------------------
    // Import
    // -----------------------------------------------------------------------
    [Fact]
    public async Task Import_creates_round_matches()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var result = await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))),
            },
        }, Admin, Ct);

        Assert.Equal(1, result.ImportedCount);
        Assert.Equal(1, await db.RoundMatches.CountAsync(m => m.RoundId == roundId));
    }

    /// <summary>
    /// The id is what lets the results refresh join on the provider's own numbering instead of on
    /// both sides spelling the club the same way.
    /// </summary>
    [Fact]
    public async Task Import_keeps_the_provider_id_on_the_match()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc),
                    externalId: "onefootball-2693565")),
            },
        }, Admin, Ct);

        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == roundId);
        Assert.Equal("onefootball-2693565", match.ExternalMatchId);
    }

    [Fact]
    public async Task Import_keeps_the_competition_matchday_on_the_match()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());
        var item = ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)));
        item.CompetitionMatchday = 15;

        await service.ImportAsync(roundId, new ImportFixturesRequest { Fixtures = { item } }, Admin, Ct);

        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == roundId);
        Assert.Equal(15, match.CompetitionMatchday);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Import_leaves_the_id_unset_when_the_source_has_none(string externalId)
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc),
                    externalId: externalId)),
            },
        }, Admin, Ct);

        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == roundId);
        Assert.Null(match.ExternalMatchId);
    }

    /// <summary>The id only ever serves as a join key, so an oversized one is dropped rather than
    /// blowing up against the column width.</summary>
    [Fact]
    public async Task Import_drops_an_id_that_would_not_fit_the_column()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc),
                    externalId: new string('x', 121))),
            },
        }, Admin, Ct);

        var match = await db.RoundMatches.FirstAsync(m => m.RoundId == roundId);
        Assert.Null(match.ExternalMatchId);
    }

    [Fact]
    public async Task Import_creates_missing_teams_with_big_seven_flag()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var result = await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                // Arsenal exists (seed, Big Seven); Crewe Alexandra is outside the
                // seeded league rosters, so it is created and is not Big Seven.
                ToImport(Fixture("Arsenal", "Crewe Alexandra", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))),
            },
        }, Admin, Ct);

        Assert.Equal(1, result.CreatedTeamCount);
        var crewe = await db.Teams.SingleAsync(t => t.Name == "Crewe Alexandra");
        Assert.False(crewe.IsBigSevenClub);
    }

    [Fact]
    public async Task Import_reuses_the_seeded_club_when_the_feed_adds_the_fc_suffix()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var result = await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                // OneFootball ships "Liverpool FC"; without the alias this created a second
                // Liverpool row, which is how the group ended up seeing the suffix.
                ToImport(Fixture("Liverpool FC", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))),
            },
        }, Admin, Ct);

        Assert.Equal(0, result.CreatedTeamCount);
        Assert.Equal(1, await db.Teams.CountAsync(t => t.Name == "Liverpool"));
        Assert.Empty(await db.Teams.Where(t => t.Name == "Liverpool FC").ToListAsync());
    }

    [Fact]
    public async Task Import_creates_big_seven_team_when_new()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        // Remove the seeded Newcastle to force creation.
        db.Teams.Remove(await db.Teams.SingleAsync(t => t.Name == "Newcastle"));
        await db.SaveChangesAsync();
        var service = CreateService(db, new FakeFixtureProvider());

        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures =
            {
                ToImport(Fixture("Newcastle United", "Burnley", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))),
            },
        }, Admin, Ct);

        var newcastle = await db.Teams.SingleAsync(t => t.Name == "Newcastle United");
        Assert.True(newcastle.IsBigSevenClub);
    }

    [Fact]
    public async Task Import_skips_duplicates_already_in_round()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());
        var fixture = ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)));

        await service.ImportAsync(roundId, new ImportFixturesRequest { Fixtures = { fixture } }, Admin, Ct);
        var second = await service.ImportAsync(roundId, new ImportFixturesRequest { Fixtures = { fixture } }, Admin, Ct);

        Assert.Equal(0, second.ImportedCount);
        Assert.Equal(1, second.SkippedDuplicateCount);
        Assert.Equal(1, await db.RoundMatches.CountAsync(m => m.RoundId == roundId));
    }

    [Fact]
    public async Task Import_deduplicates_within_the_same_batch()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());
        var fixture = ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)));

        var result = await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures = { fixture, fixture },
        }, Admin, Ct);

        Assert.Equal(1, result.ImportedCount);
        Assert.Equal(1, result.SkippedDuplicateCount);
    }

    [Fact]
    public async Task Import_requires_at_least_one_fixture()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(
            roundId, new ImportFixturesRequest(), Admin, Ct));

        Assert.Equal("fixtures.selectNone", ex.Key);
    }

    [Fact]
    public async Task Import_rejects_a_fa_cup_fixture_when_the_season_disabled_it()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        DisableFaCup(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(
            roundId, new ImportFixturesRequest
            {
                Fixtures =
                {
                    ToImport(Fixture("Luton", "Reading", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), Competition.FACup)),
                },
            }, Admin, Ct));

        Assert.Equal("season.faCupDisabled", ex.Key);
    }

    [Fact]
    public async Task Import_blocks_second_league_one_without_justification()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(
            roundId, new ImportFixturesRequest
            {
                Fixtures =
                {
                    ToImport(Fixture("Luton", "Reading", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), Competition.LeagueOne, externalId: "a")),
                    ToImport(Fixture("Wigan", "Bolton", new DateTime(2026, 8, 16, 15, 0, 0, DateTimeKind.Utc), Competition.LeagueOne, externalId: "b")),
                },
            }, Admin, Ct));

        Assert.Equal("fixtures.leagueOneSingle", ex.Key);
    }

    [Fact]
    public async Task Import_allows_two_league_one_with_justification()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        var result = await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            LeagueOneJustification = "Rodada especial com dois jogos da League One.",
            Fixtures =
            {
                ToImport(Fixture("Luton", "Reading", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), Competition.LeagueOne, externalId: "a")),
                ToImport(Fixture("Wigan", "Bolton", new DateTime(2026, 8, 16, 15, 0, 0, DateTimeKind.Utc), Competition.LeagueOne, externalId: "b")),
            },
        }, Admin, Ct);

        Assert.Equal(2, result.ImportedCount);
    }

    [Fact]
    public async Task Import_recomputes_first_match_when_round_published()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        // Seed one match and publish the round.
        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 20, 16, 0, 0, DateTimeKind.Utc))) },
        }, Admin, Ct);
        var round = await db.Rounds.Include(r => r.Matches).SingleAsync(r => r.Id == roundId);
        round.Status = RoundStatus.Published;
        round.FirstMatchStartsAt = round.Matches.Min(m => m.StartsAt);
        await db.SaveChangesAsync();

        var earlier = new DateTime(2026, 8, 18, 12, 0, 0, DateTimeKind.Utc);
        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Liverpool", "Newcastle", earlier, externalId: "c")) },
        }, Admin, Ct);

        var updated = await db.Rounds.SingleAsync(r => r.Id == roundId);
        Assert.Equal(earlier, updated.FirstMatchStartsAt);
    }

    [Fact]
    public async Task Import_audits_the_operation()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var service = CreateService(db, new FakeFixtureProvider());

        await service.ImportAsync(roundId, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))) },
        }, Admin, Ct);

        Assert.Contains(db.AuditLogs, a => a.Action == "FixturesImported");
    }

    [Fact]
    public async Task Import_blocked_on_closed_round()
    {
        using var db = CreateContext();
        var roundId = CreateDraftRound(db);
        var round = await db.Rounds.SingleAsync(r => r.Id == roundId);
        round.Status = RoundStatus.Locked;
        await db.SaveChangesAsync();
        var service = CreateService(db, new FakeFixtureProvider());

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(
            roundId, new ImportFixturesRequest
            {
                Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc))) },
            }, Admin, Ct));

        Assert.Equal("round.cannotEditClosed", ex.Key);
    }

    // --- One match, one round per season -----------------------------------
    [Fact]
    public async Task Search_flags_a_fixture_already_in_another_round_of_the_season()
    {
        using var db = CreateContext();
        var first = CreateDraftRound(db, 1);
        var second = CreateDraftRound(db, 2);
        var provider = new FakeFixtureProvider
        {
            Fixtures = { Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc)) },
        };
        var service = CreateService(db, provider);
        await service.ImportAsync(first, new ImportFixturesRequest
        {
            Fixtures = provider.Fixtures.Select(ToImport).ToList(),
        }, Admin, Ct);

        var creating = await service.SearchAsync(SearchWindow(seasonId: SeasonId), Admin, Ct);
        Assert.Equal(1, creating.Fixtures.Single().ExistingRoundNumber);
        Assert.Equal(0, creating.Fixtures.Single().ExistingRoundPart);

        var other = await service.SearchAsync(SearchWindow(roundId: second), Admin, Ct);
        Assert.Equal(1, other.Fixtures.Single().ExistingRoundNumber);

        // In its own round it is "already added", not held elsewhere.
        var own = await service.SearchAsync(SearchWindow(roundId: first), Admin, Ct);
        Assert.Null(own.Fixtures.Single().ExistingRoundNumber);
        Assert.True(own.Fixtures.Single().IsAlreadyAddedToRound);
    }

    [Fact]
    public async Task Import_refuses_a_fixture_already_in_another_round_even_when_rescheduled()
    {
        using var db = CreateContext();
        var first = CreateDraftRound(db, 1);
        var second = CreateDraftRound(db, 2);
        var service = CreateService(db, new FakeFixtureProvider());
        var original = Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), externalId: "a");
        await service.ImportAsync(first, new ImportFixturesRequest { Fixtures = { ToImport(original) } }, Admin, Ct);

        // Moved to midweek, under another provider id: still the same league pairing.
        var moved = Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 19, 19, 0, 0, DateTimeKind.Utc), externalId: "b");
        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(
            second, new ImportFixturesRequest { Fixtures = { ToImport(moved) } }, Admin, Ct));

        Assert.Equal("match.alreadyInSeason", ex.Key);
        Assert.Empty(db.RoundMatches.Where(m => m.RoundId == second));
    }

    [Fact]
    public async Task Import_refuses_the_same_provider_id_in_another_round()
    {
        using var db = CreateContext();
        var first = CreateDraftRound(db, 1);
        var second = CreateDraftRound(db, 2);
        var service = CreateService(db, new FakeFixtureProvider());
        await service.ImportAsync(first, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), externalId: "of-1")) },
        }, Admin, Ct);

        // The feed renamed a club, but it is the same fixture id.
        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => service.ImportAsync(second, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal FC", "Chelsea FC", new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc), externalId: "of-1")) },
        }, Admin, Ct));

        Assert.Equal("match.alreadyInSeason", ex.Key);
    }

    [Fact]
    public async Task Import_allows_the_reverse_fixture_and_a_match_freed_by_a_cancelled_round()
    {
        using var db = CreateContext();
        var first = CreateDraftRound(db, 1);
        var second = CreateDraftRound(db, 2);
        var service = CreateService(db, new FakeFixtureProvider());
        var kickoff = new DateTime(2026, 8, 15, 13, 30, 0, DateTimeKind.Utc);
        await service.ImportAsync(first, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", kickoff, externalId: "x1")) },
        }, Admin, Ct);

        // The return leg is another match.
        await service.ImportAsync(second, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Chelsea", "Arsenal", kickoff.AddMonths(4), externalId: "x2")) },
        }, Admin, Ct);

        // Once its round is cancelled, the first match may be used again.
        db.Rounds.Single(r => r.Id == first).Status = RoundStatus.Cancelled;
        db.SaveChanges();
        var response = await service.ImportAsync(second, new ImportFixturesRequest
        {
            Fixtures = { ToImport(Fixture("Arsenal", "Chelsea", kickoff, externalId: "x1")) },
        }, Admin, Ct);

        Assert.Equal(1, response.ImportedCount);
    }
}
