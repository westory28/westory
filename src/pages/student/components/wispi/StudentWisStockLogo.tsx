import { wisStockLogoUrl } from "../../../../lib/wisStockLogos";

/** A catalog stock's logo, or the first letter of a custom stock's name. */
export default function StudentWisStockLogo({
  stock,
}: {
  stock: { id: string; settings: { name: string } };
}) {
  const url = wisStockLogoUrl(stock.id);
  return url ? (
    <img
      className="student-wispi-logo"
      src={url}
      alt=""
      width={32}
      height={32}
      loading="lazy"
      decoding="async"
    />
  ) : (
    <span className="student-wispi-logo is-initial" aria-hidden="true">
      {stock.settings.name.slice(0, 1)}
    </span>
  );
}
