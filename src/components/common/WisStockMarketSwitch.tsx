import "./wisStockMarketSwitch.css";

export type WisStockMarketVenue = "DOMESTIC" | "OVERSEAS";

const DEFAULT_OPTIONS: ReadonlyArray<{
  value: WisStockMarketVenue;
  label: string;
  unit: string;
}> = [
  { value: "DOMESTIC", label: "국내 주식", unit: "위스" },
  { value: "OVERSEAS", label: "해외 주식", unit: "유스" },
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
      {DEFAULT_OPTIONS.map((option) => (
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
          <span>{option.label}</span>
          <small aria-hidden="true">{option.unit}</small>
        </button>
      ))}
    </div>
  );
}
