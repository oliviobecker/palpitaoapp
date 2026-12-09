using System.Net;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Palpitao.Application.Fixtures;
using Palpitao.Domain.Common;
using Palpitao.Domain.Enums;
using Palpitao.Infrastructure.ExternalData.Fixtures;
using Palpitao.UnitTests.TestSupport;

namespace Palpitao.UnitTests.Fixtures;

public class OneFootballFixtureProviderTests
{
    private static readonly CancellationToken Ct = CancellationToken.None;

    private const string EmptyContainers = """{"containers":[]}""";

    // Mirrors the real OneFootball web-experience shape: match cards nested deep
    // inside containers, each carrying kickoff + homeTeam.name + awayTeam.name.
    private static string PremierLeaguePayload => """
    {
      "containers": [
        {
          "fullWidth": {
            "component": {
              "matchCardsList": {
                "matchCards": [
                  {
                    "matchId": 111,
                    "link": "/en/match/111",
                    "kickoff": "2025-08-16T14:00:00Z",
                    "period": "PRE_MATCH",
                    "homeTeam": { "name": "Arsenal" },
                    "awayTeam": { "name": "Chelsea" }
                  },
                  {
                    "matchId": 222,
                    "kickoff": "2025-08-23T16:30:00Z",
                    "period": "PRE_MATCH",
                    "homeTeam": { "name": "Liverpool" },
                    "awayTeam": { "name": "Newcastle United" }
                  }
                ]
              }
            }
          }
        }
      ]
    }
    """;

    private static OneFootballFixtureProvider CreateProvider(StubHttpMessageHandler handler)
    {
        var http = new HttpClient(handler);
        var options = Options.Create(new FixtureOptions
        {
            Provider = "OneFootball",
            OneFootballApiBaseUrl = "https://api.onefootball.com/web-experience/en/competition",
        });
        return new OneFootballFixtureProvider(http, options, NullLogger<OneFootballFixtureProvider>.Instance);
    }

    [Fact]
    public async Task Search_extracts_nested_match_cards_in_period()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers)
        {
            Respond = url => url.Contains("premier-league-9")
                ? (HttpStatusCode.OK, PremierLeaguePayload)
                : (HttpStatusCode.OK, EmptyContainers),
        };
        var provider = CreateProvider(handler);

        var result = await provider.SearchFixturesAsync(
            new DateTime(2025, 8, 16, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 8, 17, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague },
            Ct);

        var fixture = Assert.Single(result); // only the 16 Aug card is in the window
        Assert.Equal(Competition.PremierLeague, fixture.Competition);
        Assert.Equal("Arsenal", fixture.HomeTeamName);
        Assert.Equal("Chelsea", fixture.AwayTeamName);
        Assert.Equal("OneFootball", fixture.Source);
        Assert.Equal("onefootball-111", fixture.ExternalId);
        Assert.Equal(new DateTime(2025, 8, 16, 14, 0, 0, DateTimeKind.Utc), fixture.StartsAt);
    }

    // The live shape (checked against the API on 09/12/2026): each matchday is a container
    // whose "matchCards" list sits beside a "sectionHeader" naming the round. A thin card
    // outside any section carries no round.
    private static string SectionedPayload => """
    {
      "containers": [
        {
          "fullWidth": {
            "component": {
              "matchCardsList": {
                "sections": [
                  {
                    "matchCards": [
                      { "matchId": 501, "kickoff": "2026-12-13T15:00:00Z", "homeTeam": { "name": "Liverpool" }, "awayTeam": { "name": "Manchester United" } }
                    ],
                    "sectionHeader": { "subtitle": "Matchday 15" }
                  },
                  {
                    "matchCards": [
                      { "matchId": 502, "kickoff": "2026-12-19T12:30:00Z", "homeTeam": { "name": "Brentford" }, "awayTeam": { "name": "Newcastle United" } }
                    ],
                    "sectionHeader": { "subtitle": "Matchday 16" }
                  }
                ]
              }
            }
          }
        },
        {
          "nextMatch": { "matchId": 503, "kickoff": "2026-12-14T16:30:00Z", "homeTeam": { "name": "Chelsea" }, "awayTeam": { "name": "Everton" } }
        }
      ]
    }
    """;

    [Fact]
    public async Task Search_reads_the_competition_matchday_from_the_section_header()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers)
        {
            Respond = url => url.Contains("premier-league-9")
                ? (HttpStatusCode.OK, SectionedPayload)
                : (HttpStatusCode.OK, EmptyContainers),
        };
        var provider = CreateProvider(handler);

        var result = await provider.SearchFixturesAsync(
            new DateTime(2026, 12, 13, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 12, 21, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague },
            Ct);

        Assert.Equal(15, result.Single(f => f.HomeTeamName == "Liverpool").CompetitionMatchday);
        Assert.Equal(16, result.Single(f => f.HomeTeamName == "Brentford").CompetitionMatchday);
        Assert.Null(result.Single(f => f.HomeTeamName == "Chelsea").CompetitionMatchday);
    }

    [Fact]
    public async Task Search_reads_an_fa_cup_round_name_as_its_number()
    {
        const string payload = """
        {
          "containers": [
            {
              "matchCards": [
                { "matchId": 601, "kickoff": "2027-01-09T15:00:00Z", "homeTeam": { "name": "Wrexham" }, "awayTeam": { "name": "Nottingham Forest" } }
              ],
              "sectionHeader": { "subtitle": "Third round" }
            }
          ]
        }
        """;
        var handler = new StubHttpMessageHandler(EmptyContainers)
        {
            Respond = url => url.Contains("fa-cup-17")
                ? (HttpStatusCode.OK, payload)
                : (HttpStatusCode.OK, EmptyContainers),
        };
        var provider = CreateProvider(handler);

        var result = await provider.SearchFixturesAsync(
            new DateTime(2027, 1, 9, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2027, 1, 10, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.FACup },
            Ct);

        Assert.Equal(3, Assert.Single(result).CompetitionMatchday);
    }

    [Fact]
    public async Task Search_requests_the_competition_slug()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers);
        var provider = CreateProvider(handler);

        await provider.SearchFixturesAsync(
            new DateTime(2025, 8, 16, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 8, 20, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.LeagueOne },
            Ct);

        Assert.Contains(handler.Requests, u => u.EndsWith("competition/efl-league-one-42/fixtures"));
    }

    [Fact]
    public async Task Search_covers_all_four_competitions()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers);
        var provider = CreateProvider(handler);

        await provider.SearchFixturesAsync(
            new DateTime(2025, 8, 16, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 8, 20, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague, Competition.Championship, Competition.LeagueOne, Competition.FACup },
            Ct);

        Assert.Contains(handler.Requests, u => u.Contains("premier-league-9"));
        Assert.Contains(handler.Requests, u => u.Contains("efl-championship-27"));
        Assert.Contains(handler.Requests, u => u.Contains("efl-league-one-42"));
        Assert.Contains(handler.Requests, u => u.Contains("fa-cup-17"));
    }

    [Fact]
    public async Task Search_returns_empty_off_season_without_error()
    {
        var provider = CreateProvider(new StubHttpMessageHandler(EmptyContainers)); // every slug -> empty containers

        var result = await provider.SearchFixturesAsync(
            new DateTime(2026, 6, 15, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 6, 25, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague, Competition.FACup },
            Ct);

        Assert.Empty(result);
    }

    [Fact]
    public async Task Search_tolerates_one_failing_competition()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers)
        {
            Respond = url => url.Contains("premier-league-9")
                ? (HttpStatusCode.OK, PremierLeaguePayload)
                : (HttpStatusCode.InternalServerError, "boom"),
        };
        var provider = CreateProvider(handler);

        var result = await provider.SearchFixturesAsync(
            new DateTime(2025, 8, 16, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 8, 17, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague, Competition.Championship },
            Ct);

        Assert.Equal("Arsenal", Assert.Single(result).HomeTeamName);
    }

    [Fact]
    public async Task Search_throws_when_all_competitions_fail()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers) { Respond = _ => (HttpStatusCode.InternalServerError, "boom") };
        var provider = CreateProvider(handler);

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => provider.SearchFixturesAsync(
            new DateTime(2025, 8, 16, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 8, 17, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.PremierLeague, Competition.Championship },
            Ct));

        Assert.Equal("fixtures.fetchFailed", ex.Key);
    }

    private static string WorldCupPayload => """
    {
      "containers": [{ "fullWidth": { "component": { "matchCardsList": { "matchCards": [
        { "matchId": 901, "kickoff": "2026-06-24T22:00:00Z", "round": "Group C",
          "homeTeam": { "name": "Brazil" }, "awayTeam": { "name": "Scotland" } },
        { "matchId": 902, "kickoff": "2026-06-25T22:00:00Z", "round": "Quarter-final",
          "homeTeam": { "name": "Argentina" }, "awayTeam": { "name": "France" } }
      ] } } } }]
    }
    """;

    [Fact]
    public async Task Search_world_cup_uses_the_world_cup_slug_and_infers_phases()
    {
        var handler = new StubHttpMessageHandler(EmptyContainers)
        {
            Respond = url => url.Contains("fifa-world-cup-12")
                ? (HttpStatusCode.OK, WorldCupPayload)
                : (HttpStatusCode.OK, EmptyContainers),
        };
        var provider = CreateProvider(handler);

        var result = await provider.SearchFixturesAsync(
            new DateTime(2026, 6, 24, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 6, 26, 0, 0, 0, DateTimeKind.Utc),
            new[] { Competition.FifaWorldCup },
            Ct);

        Assert.Contains(handler.Requests, r => r.Contains("fifa-world-cup-12/fixtures"));
        Assert.All(result, f => Assert.Equal(Competition.FifaWorldCup, f.Competition));
        Assert.Equal(MatchPhase.WorldCupGroupStage, result.Single(f => f.HomeTeamName == "Brazil").Phase);
        Assert.Equal(MatchPhase.WorldCupQuarterFinal, result.Single(f => f.HomeTeamName == "Argentina").Phase);
    }
}
