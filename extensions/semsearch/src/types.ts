export type FileKind =
  | "obsidian"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "document"
  | "code";

export interface Preferences {
  daemonUrl?: string;
}

export interface SearchHit {
  file_id: number;
  segment_id: number;
  path: string;
  file_name: string;
  kind: FileKind;
  segment_kind: string;
  modality: string;
  score: number;
  cosine?: number | null;
  z_score?: number | null;
  strong: boolean;
  loc?: number | null;
  loc_end?: number | null;
  excerpt: string;
  thumb_path?: string | null;
  vault_name?: string | null;
  open_uri?: string | null;
  mtime: number;
  size: number;
}

export interface SearchResponse {
  query: string;
  results: SearchHit[];
  strong_count: number;
  weak_count: number;
  took_ms: number;
}
