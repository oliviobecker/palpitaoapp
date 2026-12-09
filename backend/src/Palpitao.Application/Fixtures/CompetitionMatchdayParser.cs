using System.Globalization;
using System.Text.RegularExpressions;

namespace Palpitao.Application.Fixtures;

/// <summary>
/// Reads the competition's own round ("matchday") out of the label a fixtures/results source
/// prints for it: OneFootball's section header ("Matchday 15", "Third round"), API-Football's
/// <c>league.round</c> ("Regular Season - 15") or a bare number. Anything that names a stage
/// rather than a numbered round — "Round of 16", "Quarter-finals", "Group C" — is not a
/// matchday and reads as null: the stage already lives on the match's phase.
/// </summary>
public static partial class CompetitionMatchdayParser
{
    /// <summary>Smallest matchday accepted from a source or an admin.</summary>
    public const int Min = 1;

    /// <summary>Largest matchday accepted (a 24-club league plays 46; cups far fewer).</summary>
    public const int Max = 99;

    private static readonly Dictionary<string, int> Ordinals = new(StringComparer.OrdinalIgnoreCase)
    {
        ["first"] = 1,
        ["second"] = 2,
        ["third"] = 3,
        ["fourth"] = 4,
        ["fifth"] = 5,
        ["sixth"] = 6,
    };

    public static int? Parse(string? label)
    {
        if (string.IsNullOrWhiteSpace(label))
        {
            return null;
        }

        var text = label.Trim();

        var numbered = Numbered().Match(text);
        if (numbered.Success)
        {
            return InRange(numbered.Groups["n"].Value);
        }

        var ordinal = OrdinalRound().Match(text);
        if (ordinal.Success && Ordinals.TryGetValue(ordinal.Groups["word"].Value, out var n))
        {
            return n;
        }

        return null;
    }

    private static int? InRange(string digits)
        => int.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n is >= Min and <= Max
            ? n
            : null;

    /// <summary>
    /// "Matchday 15", "Round 3", "Gameweek 7", "Rodada 15", "Regular Season - 15",
    /// "Group Stage - 2" or just "15". "Round of 16" does not match: "of" is not a number.
    /// </summary>
    [GeneratedRegex(
        @"^(?:(?:matchday|match\s*day|round|gameweek|game\s*week|rodada|regular\s+season\s*-|group\s+stage\s*-)\s*)?(?<n>\d{1,3})$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Numbered();

    /// <summary>The FA Cup's "Third round" / "First round proper".</summary>
    [GeneratedRegex(
        @"^(?<word>first|second|third|fourth|fifth|sixth)\s+round(?:\s+proper)?$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex OrdinalRound();
}
