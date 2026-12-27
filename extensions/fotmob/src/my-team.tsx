import { List } from "@vicinae/api";
import { useFollowing } from "./follow";
import { TeamPage } from "./team";

export default function MyTeam() {
  const following = useFollowing();
  if (!following) return <List isLoading />;
  const team = following.teams.find((t) => t.id === following.myTeam);
  return <TeamPage key={following.myTeam} id={following.myTeam} name={team?.name ?? "My Team"} />;
}
