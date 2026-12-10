import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Image,
  LaunchProps,
  List,
} from "@vicinae/api";
import { useState } from "react";
import { EMPTY_QUERY_PLACEHOLDER } from "./constants";
import { useIpLookup, useOwnAddresses } from "./hooks";
import type { IpFamily, IpInfo } from "./types";
import {
  countryFlagEmoji,
  countryFlagUrl,
  formatCoordinates,
  formatCountry,
  formatLocation,
  formatReport,
  formatTimezone,
  mapUrl,
} from "./utils";

interface IpListItemProps {
  info: IpInfo;
  onRefresh: () => void;
}

function IpListItem({ info, onRefresh }: IpListItemProps) {
  const flag = countryFlagUrl(info.countryCode);
  const flagIcon: Image.ImageLike = flag
    ? { source: flag, fallback: Icon.Flag, mask: Image.Mask.RoundedRectangle }
    : Icon.Globe01;
  const emoji = countryFlagEmoji(info.countryCode);
  const country = formatCountry(info);
  const timezone = formatTimezone(info);
  const location = formatLocation(info);
  const subtitle = [info.isp, location].filter(Boolean).join(" · ");
  const coordinates = formatCoordinates(info);
  const target = mapUrl(info);

  return (
    <List.Item
      id={`ip-${info.ip}`}
      title={info.ip}
      subtitle={subtitle || "No geolocation data"}
      icon={flagIcon}
      accessories={[
        {
          tag: {
            value: `IPv${info.family}`,
            color: info.family === 4 ? Color.Blue : Color.Purple,
          },
        },
        ...(info.countryCode
          ? [{ tag: { value: `${emoji} ${info.countryCode}` } }]
          : []),
      ]}
      detail={
        <List.Item.Detail
          metadata={
            <List.Item.Detail.Metadata>
              <List.Item.Detail.Metadata.Label
                title="Address"
                text={info.ip}
                icon={Icon.Network}
              />
              <List.Item.Detail.Metadata.Label
                title="Family"
                text={`IPv${info.family}`}
              />
              {info.isp ? (
                <List.Item.Detail.Metadata.Label
                  title="ISP"
                  text={info.isp}
                  icon={Icon.Building}
                />
              ) : null}
              {info.org && info.org !== info.isp ? (
                <List.Item.Detail.Metadata.Label
                  title="Organization"
                  text={info.org}
                />
              ) : null}
              {info.asn ? (
                <List.Item.Detail.Metadata.Label
                  title="ASN"
                  text={info.asn}
                  icon={Icon.Hashtag}
                />
              ) : null}
              {country ? (
                <List.Item.Detail.Metadata.Label
                  title="Country"
                  text={country}
                  icon={flagIcon}
                />
              ) : null}
              {info.region ? (
                <List.Item.Detail.Metadata.Label
                  title="Region"
                  text={info.region}
                  icon={Icon.Map}
                />
              ) : null}
              {info.city ? (
                <List.Item.Detail.Metadata.Label
                  title="City"
                  text={info.city}
                  icon={Icon.Geopin}
                />
              ) : null}
              {info.postal ? (
                <List.Item.Detail.Metadata.Label
                  title="Postal code"
                  text={info.postal}
                />
              ) : null}
              {timezone ? (
                <List.Item.Detail.Metadata.Label
                  title="Timezone"
                  text={timezone}
                  icon={Icon.Clock}
                />
              ) : null}
              {coordinates ? (
                <List.Item.Detail.Metadata.Label
                  title="Coordinates"
                  text={coordinates}
                  icon={Icon.Compass}
                />
              ) : null}
            </List.Item.Detail.Metadata>
          }
        />
      }
      actions={
        <ActionPanel>
          <Action.CopyToClipboard title="Copy IP address" content={info.ip} />
          <Action.CopyToClipboard
            title="Copy report"
            content={formatReport(info)}
            shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
          />
          {target ? (
            <Action.OpenInBrowser
              title="View on map"
              url={target}
              icon={Icon.Map}
            />
          ) : null}
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            shortcut={{ modifiers: ["cmd"], key: "r" }}
            onAction={onRefresh}
          />
        </ActionPanel>
      }
    />
  );
}

export default function IpLookup(
  props: LaunchProps<{ arguments: { ip?: string } }>,
) {
  const [query, setQuery] = useState(props.arguments?.ip?.trim() ?? "");
  const own = useOwnAddresses();
  const lookup = useIpLookup(query);

  const isSearching = query.trim().length > 0;
  const missingFamilies: IpFamily[] = isSearching
    ? []
    : ([4, 6] as IpFamily[]).filter(
        (family) => !own.items.some((info) => info.family === family),
      );

  const emptyTitle = isSearching
    ? lookup.isLoading
      ? "Looking up the IP…"
      : "No results"
    : own.isLoading
      ? "Detecting your public IP…"
      : "Could not detect your IP";

  const emptyDescription = isSearching
    ? (lookup.error ?? "Type a valid IPv4 or IPv6 address.")
    : (own.error ?? "Check your internet connection.");

  return (
    <List
      isLoading={own.isLoading || lookup.isLoading}
      isShowingDetail
      searchBarPlaceholder={EMPTY_QUERY_PLACEHOLDER}
      onSearchTextChange={setQuery}
    >
      {isSearching ? (
        <List.Section title="Lookup">
          {lookup.result ? (
            <IpListItem info={lookup.result} onRefresh={lookup.reload} />
          ) : null}
        </List.Section>
      ) : (
        <List.Section title="Your connection">
          {own.items.map((info) => (
            <IpListItem key={info.ip} info={info} onRefresh={own.reload} />
          ))}
          {missingFamilies.map((family) => (
            <List.Item
              key={`missing-${family}`}
              id={`missing-${family}`}
              title={`IPv${family} unavailable`}
              subtitle={`This network has no IPv${family} connectivity`}
              icon={Icon.Globe01}
            />
          ))}
        </List.Section>
      )}
      <List.EmptyView
        icon={Icon.Globe01}
        title={emptyTitle}
        description={emptyDescription}
      />
    </List>
  );
}
