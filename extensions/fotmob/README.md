# FotMob for Vicinae

Football matches in the launcher, read from FotMob's public pages. Works on Linux, macOS and Windows through Vicinae.

**Matches** lists a day's games from the teams and leagues you follow. Ctrl+L and Ctrl+H change the day.

**My Team** shows your team's next match, form, fixtures, table, squad, stats, transfers, history and news. It starts as Manchester United.

Leagues and players have their own pages too. Open a league from Following, and a player from a squad, a match or a league's stats.

**Following** is where you search for teams and leagues, follow them and choose My Team. It starts with Manchester United, the Premier League, the Champions League and the Europa League.

Each match has seven pages: overview, line-ups, shots, passing, movement, players and head to head.

**Search FotMob** finds teams, players, leagues and matches. **Football News** covers what you follow, plus trending stories.

**Next Match** shows your team's next kick-off or current score beside its name in the launcher. It updates every 5 minutes.

## Live scores

Live scores work without a key or an account. They come from [GOAL API](https://goal-api.com) through a small relay at `fotmob-live.h1n054ur.dev`, run by the extension's author. The server asks GOAL API once for everybody, so more users don't mean more requests.

A score is usually one to two minutes behind the match. If the server can't be reached, the pages show FotMob's own score, which can be 10 minutes old.

The icon comes from the [Raycast FotMob extension](https://github.com/raycast/extensions/tree/main/extensions/fotmob) by iamlas, MIT licensed.
