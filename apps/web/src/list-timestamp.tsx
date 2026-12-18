const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });
const time = new Intl.DateTimeFormat("en-US", { timeStyle: "short", hour12: true });

export function ListTimestamp({ value, format }: { value: string; format?: "inline" | "date" }) {
  const instant = new Date(value);
  return <time dateTime={value} title={instant.toLocaleString("ja-JP")} className="block whitespace-nowrap tabular-nums">
    {date.format(instant)}
    {format === "inline" ? ", " + time.format(instant) : format !== "date" &&
      <span className="block text-xs text-(--color-text-secondary)">{time.format(instant)}</span>}
  </time>;
}
