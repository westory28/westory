/** The overseas unit was renamed 유스 → 어스 (2026-12-03). Server messages now
 * use the new name; this keeps any older function revision or cached message
 * that still says 유스 from reaching the screen. */
export const wisStockUnitText = (message = "") =>
  message.replace(/유스/g, "어스");
