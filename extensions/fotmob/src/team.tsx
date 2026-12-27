import { Action, ActionPanel, Grid, Icon, List, useNavigation } from "@vicinae/api";
import { drawLineup } from "./draw";
import {
  drawBanner,
  drawFixtures,
  drawForm,
  drawMatch,
  drawRankings,
  drawRun,
  drawSeasons,
  drawTable,
  drawTitle,
  drawTopPlayers,
  drawTransfers,
  drawTrophies,
  isAhead,
  isPlaying,
} from "./draw-team";
import { isFollowed, follow, makeMyTeam, unfollow, useFollowing } from "./follow";
import Following from "./following";
import {
  Fixture,
  loadNews,
  loadTeam,
  NewsItem,
  playerImage,
  Saved,
  SquadPlayer,
  Table,
  Team,
  teamLogo,
  teamUrl,
  withCurrentStatus,
} from "./fotmob";
import { crest, Images, photo, smallCrest, useImages } from "./images";
import { liveStatus, useLive } from "./live";
import { MatchPage } from "./match";
import { MatchItem } from "./match-item";
import { NewsRow } from "./news";
import { PlayerActions } from "./player";
import { NotLoaded, Tab, Tabs } from "./tabs";
import { useLoad } from "./use-load";

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join("\n\n");
const shortDate = (value: string) => new Date(value).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

function overview(team: Team, fixtures: Fixture[], images: Images, problem?: string): string {
  const match = fixtures.find(isPlaying) ?? fixtures.find(isAhead);
  const out = team.squad.flatMap((g) => g.players).filter((p) => p.back);
  return join(
    drawBanner(team, images),
    problem && `*${problem}. Showing the saved copy.*`,
    match && `### ${isPlaying(match) ? "Playing now" : "Next match"}\n\n${drawMatch(match, images)}`,
    fixtures.some((f) => f.status.finished) && `### Last five\n\n${drawForm(fixtures, team.id, images)}`,
    team.top.length > 0 && `### Leading the team\n\n${drawTopPlayers(team.top, images)}`,
    team.run.length > 0 && `### League run\n\n${drawRun(team, images)}\n\nGreen is an easier game, red a harder one.`,
    out.length > 0 && `### Out or doubtful\n${out.map((p) => `- **${p.name}**: ${p.back}`).join("\n")}`,
  );
}

function squadText(team: Team): string {
  const colour = team.colour ?? "#3987e5";
  return join(
    team.lineup && `### Last line-up${team.lineup.formation ? `, ${team.lineup.formation}` : ""}\n\n${drawLineup(team.lineup, colour)}`,
    ...team.squad.map((g) => `**${g.title}:** ${g.players.map((p) => p.name).join(", ")}`),
  );
}

const newsText = (news: NewsItem[]) =>
  join(
    ...news.slice(0, 4).map((n) => join(n.picture && `![${n.title.replace(/[[\]]/g, "")}](${n.picture})`, `### ${n.title}`, `${n.source}, ${shortDate(n.at)} · [Read](${n.url})`)),
    news.length > 4 && `### More\n${news.slice(4).map((n) => `- [${n.title}](${n.url}) · ${n.source}`).join("\n")}`,
  );

export function Fixtures({ name, fixtures }: { name: string; fixtures: Fixture[] }) {
  const past = fixtures.filter((f) => !isPlaying(f) && !isAhead(f)).reverse();
  const section = (title: string, list: Fixture[]) =>
    list.length > 0 && (
      <List.Section title={title}>
        {list.map((f) => (
          <MatchItem key={f.id} fixture={f} date={`${shortDate(f.status.utcTime)} · ${f.league}`} />
        ))}
      </List.Section>
    );
  return (
    <List navigationTitle={`${name}: Fixtures`} searchBarPlaceholder="Search fixtures and results">
      {section("Playing Now", fixtures.filter(isPlaying))}
      {section("Upcoming", fixtures.filter(isAhead))}
      {section("Results", past)}
    </List>
  );
}

export function Tables({ name, tables, id }: { name: string; tables: Table[]; id?: number }) {
  const { push } = useNavigation();
  return (
    <List navigationTitle={`${name}: Table`} searchBarPlaceholder="Search the table">
      {tables.map((table) => (
        <List.Section key={table.name} title={table.name} subtitle="Won, drawn, lost · goals · points">
          {table.rows.map((r) => (
            <List.Item
              key={r.id}
              title={`${r.position}. ${r.name}`}
              icon={teamLogo(r.id)}
              accessories={[
                ...(r.id === id ? [{ tag: "This team" }] : []),
                { text: `${r.won}-${r.drawn}-${r.lost}` },
                { text: r.goals },
                { tag: String(r.points) },
              ]}
              actions={
                <ActionPanel>
                  <Action title="Show Team" icon={Icon.TwoPeople} onAction={() => push(<TeamPage id={r.id} name={r.name} />)} />
                  <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={teamUrl(r.id)} />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      ))}
    </List>
  );
}

const playerNote = (p: SquadPlayer) =>
  [p.position, p.rating?.toFixed(2), p.goals ? `${p.goals} goals` : "", p.assists ? `${p.assists} assists` : ""].filter(Boolean).slice(0, 2).join(" · ");

function Squad({ team }: { team: Team }) {
  return (
    <Grid columns={5} navigationTitle={`${team.name}: Squad`} searchBarPlaceholder="Search the squad">
      {team.squad.map((group) => (
        <Grid.Section key={group.title} title={group.title}>
          {group.players.map((p) => (
            <Grid.Item
              key={p.id}
              title={p.shirt ? `${p.shirt} ${p.name}` : p.name}
              subtitle={p.back ? `Out: ${p.back}` : playerNote(p)}
              content={playerImage(p.id)}
              actions={<PlayerActions id={p.id} name={p.name} />}
            />
          ))}
        </Grid.Section>
      ))}
    </Grid>
  );
}

function News({ name, news }: { name: string; news: NewsItem[] }) {
  return (
    <List isShowingDetail navigationTitle={`${name}: News`} searchBarPlaceholder="Search news">
      {news.map((n) => (
        <NewsRow key={n.id} item={n} />
      ))}
    </List>
  );
}

function pictures(team: Team): string[] {
  const sides = team.fixtures.flatMap((f) => [f.home.id, f.away.id]);
  const match = team.fixtures.find(isPlaying) ?? team.fixtures.find(isAhead);
  return [
    crest(team.id),
    ...(match ? [crest(match.home.id), crest(match.away.id)] : []),
    ...[...sides, ...team.run.map((m) => m.opponentId), ...team.tables.flatMap((t) => t.rows.map((r) => r.id))].map(smallCrest),
    ...team.transfers.flatMap((g) => g.moves.flatMap((m) => (m.clubId ? [smallCrest(m.clubId)] : []))),
    ...team.top.map((t) => photo(t.players[0].id)),
  ];
}

async function load(id: number): Promise<Saved<Team>> {
  const page = await loadTeam(id);
  return { ...page, data: { ...page.data, fixtures: await withCurrentStatus(page.data.fixtures) } };
}

export function TeamPage({ id, name }: { id: number; name: string }) {
  const { push } = useNavigation();
  const following = useFollowing();
  const { data: page, error, isLoading, reload } = useLoad(() => load(id), String(id), 60_000);
  const news = useLoad(() => loadNews(id), String(id));
  const live = useLive(page?.data.fixtures ?? []);
  const images = useImages(page ? pictures(page.data) : []);

  if (!page) return <NotLoaded title={name} error={error} isLoading={isLoading} reload={reload} url={teamUrl(id)} />;

  const team = page.data;
  const fixtures = team.fixtures.map((f) => ({ ...f, status: liveStatus(f.status, live.scores[f.id]) }));
  const playing = fixtures.find(isPlaying) ?? fixtures.find(isAhead);
  const entry = { type: "team" as const, id, name: team.name };
  const mine = following?.myTeam === id;
  const followed = following && isFollowed(following, entry);

  const common = (
    <>
      <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={teamUrl(id)} />
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
      <ActionPanel.Section title="Following">
        {following && !mine && <Action title="Make My Team" icon={Icon.Star} onAction={() => makeMyTeam(entry)} />}
        {following && !followed && <Action title="Follow" icon={Icon.Plus} onAction={() => follow(entry)} />}
        {followed && !mine && <Action title="Unfollow" icon={Icon.Minus} onAction={() => unfollow(entry)} />}
        <Action title="Choose Teams and Leagues" icon={Icon.Pencil} onAction={() => push(<Following />)} />
      </ActionPanel.Section>
    </>
  );

  const results = fixtures.filter((f) => f.status.finished).slice(-7).reverse();
  const tabs: Tab[] = [
    {
      name: "Overview",
      icon: Icon.House,
      page: overview(team, fixtures, images, page.problem),
      more: playing && <MatchPage fixture={playing} />,
      moreTitle: playing && isPlaying(playing) ? "Show Current Match" : "Show Next Match",
    },
    {
      name: "Fixtures",
      icon: Icon.Calendar,
      page: join(
        fixtures.some(isAhead) && `### Upcoming\n\n${drawFixtures(fixtures.filter(isAhead).slice(0, 7), id, images)}`,
        results.length > 0 && `### Results\n\n${drawFixtures(results, id, images)}`,
      ),
      more: fixtures.length > 0 && <Fixtures name={team.name} fixtures={fixtures} />,
      moreTitle: "Show All Fixtures",
    },
    {
      name: "Table",
      icon: Icon.BarChart,
      page: join(...team.tables.map((t) => `### ${t.name}\n\n${drawTable(t, id, images)}`)),
      more: team.tables.length > 0 && <Tables name={team.name} tables={team.tables} id={id} />,
      moreTitle: "Show Full Table",
    },
    {
      name: "Squad",
      icon: Icon.TwoPeople,
      page: squadText(team),
      more: team.squad.length > 0 && <Squad team={team} />,
      moreTitle: "Show Each Player",
    },
    { name: "Stats", icon: Icon.LineChart, page: team.rankings.length > 0 ? `### Where they rank in the league\n\n${drawRankings(team.rankings, team.tables[0]?.rows.length || 20)}` : "" },
    {
      name: "Transfers",
      icon: Icon.Switch,
      page: join(...team.transfers.filter((g) => g.moves.length).map((g) => `### ${g.title}\n\n${drawTransfers(g.moves, images)}`)),
    },
    {
      name: "History",
      icon: Icon.Trophy,
      page: join(
        team.trophies.length > 0 && `### Trophies\n\n${drawTrophies(team.trophies)}`,
        team.seasons.length > 1 && `### League finishes\n\n${drawSeasons(team.seasons, team.colour)}`,
      ),
    },
    {
      name: "News",
      icon: Icon.BlankDocument,
      page: news.data ? newsText(news.data) : (news.error ?? "Loading news"),
      more: Boolean(news.data?.length) && <News name={team.name} news={news.data ?? []} />,
      moreTitle: "Show All News",
    },
  ];

  return (
    <Tabs
      title={team.name}
      isLoading={isLoading}
      tabs={tabs.map((tab) => {
        const body = tab.page || "FotMob has nothing here for this team.";
        return { ...tab, page: tab.name === "Overview" ? body : join(drawTitle(id, team.name, tab.name, team.colour, images), body) };
      })}
    >
      {common}
    </Tabs>
  );
}
