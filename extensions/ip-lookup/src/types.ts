export type IpFamily = 4 | 6;

export interface ParsedIp {
  ip: string;
  family: IpFamily;
}

export interface IpInfo {
  ip: string;
  family: IpFamily;
  country?: string | undefined;
  countryCode?: string | undefined;
  region?: string | undefined;
  city?: string | undefined;
  postal?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  isp?: string | undefined;
  org?: string | undefined;
  asn?: string | undefined;
  timezone?: string | undefined;
  timezoneAbbr?: string | undefined;
  utcOffset?: string | undefined;
}

export interface OwnAddress {
  ip: string;
  family: IpFamily;
}

export interface IpWhoResponse {
  ip?: string;
  success?: boolean;
  message?: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  postal?: string;
  latitude?: number;
  longitude?: number;
  connection?: {
    asn?: number;
    org?: string;
    isp?: string;
  };
  timezone?: {
    id?: string;
    abbr?: string;
    utc?: string;
  };
}

export interface IpApiCoResponse {
  ip?: string;
  error?: boolean;
  reason?: string;
  country_name?: string;
  country_code?: string;
  region?: string;
  city?: string;
  postal?: string;
  latitude?: number;
  longitude?: number;
  org?: string;
  asn?: string;
  timezone?: string;
  utc_offset?: string;
}
