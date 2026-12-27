import { list } from "../mdm";

type Input = {
  /** Only downloads with this status. Leave out for all of them. */
  status?: "Queued" | "Downloading" | "Stopped" | "Complete" | "Error";
  /** Only downloads whose file name or link contains this text. */
  search?: string;
};

export default async function tool({ status, search }: Input) {
  const { downloads, queues, speed } = await list();
  const wanted = search?.toLowerCase();
  const found = downloads.filter((d) => (!status || d.status === status) && (!wanted || `${d.file} ${d.url}`.toLowerCase().includes(wanted)));
  return {
    speed,
    queues: queues.map(({ name, running }) => ({ name, running })),
    total: found.length,
    downloads: found
      .sort((a, b) => b.id - a.id)
      .slice(0, 50)
      .map(({ id, file, status, size, downloaded, speed, left, error }) => ({ id, file, status, size, downloaded, speed, left, error })),
  };
}
