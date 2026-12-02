/** The overseas unit was renamed 유스 → 어스 (2026-12-03). Deployed Functions
 * still word a few failure messages with the old name, so the screens rename
 * it when they show a server message. */
export const wisStockUnitText = (message = "") =>
  message.replace(/유스/g, "어스");
