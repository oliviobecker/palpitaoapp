using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Palpitao.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddRoundMatchCompetitionMatchday : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CompetitionMatchday",
                table: "RoundMatches",
                type: "integer",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CompetitionMatchday",
                table: "RoundMatches");
        }
    }
}
