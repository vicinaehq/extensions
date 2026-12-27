import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import { drawCareer, drawJobs, drawMeasures, drawPlayer, drawPlayerMatches, drawPlayerShots, drawWorth, euros } from "./draw-player";
import { drawMatch, drawTitle, drawTrophies } from "./draw-team";
import { loadPlayer, Player, playerUrl } from "./fotmob";
import { crest, photo, smallCrest, useImages } from "./images";
import { MatchItem } from "./match-item";
import { MatchPage } from "./match";
import { Tab, Tabs, NotLoaded } from "./tabs";
import { TeamPage } from "./team";
import { useLoad } from "./use-load";

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join("\n\n");

function pictures(p: Player): string[] {
  const { next } = p;
  return [
    photo(p.id),
    ...(p.team ? [crest(p.team.id)] : []),
    ...(next ? [crest(next.home.id), crest(next.away.id)] : []),
    ...p.matches.slice(0, 14).flatMap((m) => [smallCrest(m.fixture.home.id), smallCrest(m.fixture.away.id)]),
    ...[...p.career, ...p.national, ...p.jobs].map((s) => smallCrest(s.teamId)),
  ];
}

function Matches({ player }: { player: Player }) {
  return (
    <List navigationTitle={`${player.name}: Matches`} searchBarPlaceholder="Search matches">
      {player.matches.map((m) => {
        const did = [m.minutes ? `${m.minutes} min` : "unused", m.goals && `${m.goals} G`, m.assists && `${m.assists} A`, m.rating?.toFixed(1)];
        return <MatchItem key={m.fixture.id} fixture={m.fixture} date={did.filter(Boolean).join(" · ")} />;
      })}
    </List>
  );
}

export function PlayerPage({ id, name }: { id: number; name: string }) {
  const { push } = useNavigation();
  const { data: page, error, isLoading, reload } = useLoad(() => loadPlayer(id), String(id));
  const images = useImages(page ? pictures(page.data) : []);
  if (!page) return <NotLoaded title={name} error={error} isLoading={isLoading} reload={reload} url={playerUrl(id)} />;

  const p = page.data;
  const { team, next } = p;
  const head = (note: string) => (team ? drawTitle(team.id, p.name, note, p.colour, images) : `# ${p.name}`);
  const goals = p.shots.filter((s) => s.eventType === "Goal").length;
  const tabs: (Tab | false)[] = [
    {
      name: "Overview",
      icon: Icon.Person,
      page: join(
        drawPlayer(p, images),
        page.problem && `*${page.problem}. Showing the saved copy.*`,
        p.injury && `**Out:** ${p.injury}`,
        p.facts.map(([title, value]) => `**${title}:** ${value}`).join(" · "),
        p.traits.length > 0 && `### Against others in the position\n\n${drawMeasures(p.traits)}`,
        p.jobs.length > 0 && `### As a manager\n\n${drawJobs(p.jobs.slice(0, 6), images)}`,
        p.matches.length > 0 && `### Last five\n\n${drawPlayerMatches(p.matches.slice(0, 5), images)}`,
        next && `### Next match\n\n${drawMatch(next, images)}`,
      ),
      more: next && <MatchPage fixture={next} />,
      moreTitle: "Show Next Match",
    },
    p.groups.length > 0 && {
      name: "Stats",
      icon: Icon.LineChart,
      page: join(
        head(p.seasonName ?? "Stats"),
        "Totals, with each bar comparing the rate per 90 minutes.",
        ...p.groups.map((g) => `### ${g.title}\n\n${drawMeasures(g.items)}`),
      ),
    },
    p.shots.length > 0 && {
      name: "Shots",
      icon: Icon.BullsEye,
      page: join(
        head(`${p.shots.length} shots, ${goals} ${goals === 1 ? "goal" : "goals"}`),
        drawPlayerShots(p.shots, p.colour),
        "Bigger circles are better chances. Goals are filled with the team's colour.",
      ),
    },
    p.matches.length > 0 && {
      name: "Matches",
      icon: Icon.Calendar,
      page: join(head("Matches"), drawPlayerMatches(p.matches.slice(0, 14), images)),
      more: <Matches player={p} />,
      moreTitle: "Show All Matches",
    },
    p.jobs.length > 6 && { name: "Manager", icon: Icon.TwoPeople, page: join(head("As a manager"), drawJobs(p.jobs, images)) },
    p.career.length > 0 && {
      name: "Career",
      icon: Icon.Clock,
      page: join(head("Career"), drawCareer(p.career, images), p.national.length > 0 && `### National team\n\n${drawCareer(p.national, images)}`),
    },
    p.worth.length > 1 && {
      name: "Market Value",
      icon: Icon.Coins,
      page: join(head(euros(p.worth[p.worth.length - 1].value)), drawWorth(p.worth, p.colour)),
    },
    p.trophies.length > 0 && {
      name: "Trophies",
      icon: Icon.Trophy,
      page: join(head("Trophies"), drawTrophies(p.trophies), ...p.trophies.map((t) => `**${t.name}:** ${t.seasons?.join(", ")}`)),
    },
  ];
  return (
    <Tabs title={p.name} isLoading={isLoading} tabs={tabs.filter((t): t is Tab => Boolean(t))}>
      {team && <Action title={`Show ${team.name}`} icon={Icon.TwoPeople} onAction={() => push(<TeamPage id={team.id} name={team.name} />)} />}
      <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={playerUrl(id)} />
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
    </Tabs>
  );
}

export function ShowPlayer({ id, name }: { id: number; name: string }) {
  const { push } = useNavigation();
  return <Action title="Show Player" icon={Icon.Person} onAction={() => push(<PlayerPage id={id} name={name} />)} />;
}

export function PlayerActions({ id, name }: { id: number; name: string }) {
  return (
    <ActionPanel>
      <ShowPlayer id={id} name={name} />
      <Action.OpenInBrowser title="Open Player in FotMob" icon={Icon.Globe} url={playerUrl(id)} />
    </ActionPanel>
  );
}
