import "./wisStockMarketSwitch.css";

export type WisStockMarketVenue = "DOMESTIC" | "OVERSEAS";

/** Korean peninsula outline with Jeju, projected from coastline lat/long points at true proportions. */
export function PeninsulaIcon() {
  return (
    <svg
      className="wis-market-switch__icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M6.5 7.5 L9.8 5.1 L13.1 4.6 L12.9 3.4 L14.9 3.0 L16.2 1.4 L17.5 2.8 L15.9 3.8 L14.9 6.1 L12.1 8.0 L11.8 9.3 L13.8 11.3 L14.3 12.2 L15.2 13.8 L15.5 15.7 L15.2 16.9 L14.6 17.7 L13.5 18.3 L12.3 18.6 L11.6 19.0 L10.2 19.4 L10.0 18.4 L10.3 15.9 L9.6 14.3 L10.7 13.9 L10.3 12.8 L10.1 12.3 L8.8 11.7 L7.7 12.0 L7.2 11.3 L8.2 10.2 L8.4 8.4 L7.0 8.0 Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <ellipse cx="10.3" cy="21.4" rx="1.2" ry="0.6" fill="currentColor" />
    </svg>
  );
}

export function GlobeIcon() {
  return (
    <svg
      className="wis-market-switch__icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.16" />
      <ellipse cx="12" cy="12" rx="3.8" ry="9" />
      <path d="M3 12h18M4.6 7.3h14.8M4.6 16.7h14.8" />
    </svg>
  );
}

const DEFAULT_OPTIONS: ReadonlyArray<{
  value: WisStockMarketVenue;
  label: string;
  coin: string;
  unit: string;
  Icon: typeof PeninsulaIcon;
}> = [
  {
    value: "DOMESTIC",
    label: "국내 주식",
    coin: "Ws",
    unit: "위스",
    Icon: PeninsulaIcon,
  },
  {
    value: "OVERSEAS",
    label: "해외 주식",
    coin: "Us",
    unit: "어스",
    Icon: GlobeIcon,
  },
];

/** 국내 / 해외 selector under a WsPI tab (teacher and student portals). */
export default function WisStockMarketSwitch({
  value,
  onChange,
  label = "시장 선택",
  disabled = false,
}: {
  value: WisStockMarketVenue;
  onChange: (value: WisStockMarketVenue) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div className="wis-market-switch" role="group" aria-label={label}>
      {DEFAULT_OPTIONS.map(({ Icon, ...option }) => (
        <button
          key={option.value}
          type="button"
          className="wis-market-switch__option"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => {
            if (value !== option.value) onChange(option.value);
          }}
        >
          <Icon />
          <span>{option.label}</span>
          <span
            className="wis-market-switch__coin"
            title={option.unit}
            aria-hidden="true"
          >
            {option.coin}
          </span>
        </button>
      ))}
    </div>
  );
}
