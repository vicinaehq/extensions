export interface MxRecord {
  exchange: string;
  priority: number;
}

export interface SrvRecord {
  name: string;
  port: number;
  priority: number;
  weight: number;
}

export interface SoaRecord {
  nsname: string;
  hostmaster: string;
  serial: number;
  refresh: number;
  retry: number;
  expire: number;
  minttl: number;
}

export interface DnsResult {
  query: string;
  a: string[];
  aaaa: string[];
  mx: MxRecord[];
  txt: string[];
  ns: string[];
  cname: string[];
  soa: SoaRecord | null;
  srv: SrvRecord[];
  errors: string[];
}
