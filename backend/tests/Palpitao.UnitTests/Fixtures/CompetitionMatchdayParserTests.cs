using Palpitao.Application.Fixtures;

namespace Palpitao.UnitTests.Fixtures;

public class CompetitionMatchdayParserTests
{
    [Theory]
    [InlineData("Matchday 15", 15)]
    [InlineData("matchday 1", 1)]
    [InlineData("  Matchday 46 ", 46)]
    [InlineData("Round 3", 3)]
    [InlineData("Gameweek 7", 7)]
    [InlineData("Rodada 22", 22)]
    [InlineData("Regular Season - 15", 15)]
    [InlineData("Group Stage - 2", 2)]
    [InlineData("12", 12)]
    [InlineData("Third round", 3)]
    [InlineData("First Round Proper", 1)]
    [InlineData("fifth round", 5)]
    public void Reads_the_number_of_a_numbered_round(string label, int expected)
        => Assert.Equal(expected, CompetitionMatchdayParser.Parse(label));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Round of 16")]
    [InlineData("Round of 32")]
    [InlineData("Quarter-finals")]
    [InlineData("Semi-finals")]
    [InlineData("Final")]
    [InlineData("Group C")]
    [InlineData("Matchday")]
    [InlineData("Matchday 0")]
    [InlineData("Matchday 100")]
    [InlineData("Seventh round")]
    public void Anything_that_is_not_a_numbered_round_is_null(string? label)
        => Assert.Null(CompetitionMatchdayParser.Parse(label));
}
