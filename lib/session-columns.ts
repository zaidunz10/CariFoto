/**
 * Session columns the browser may receive. photographer_id is left out on purpose: it holds
 * the photographer's email or account id. Pages that need it read it on the server only.
 */
export const BROWSER_SESSION_COLUMNS =
  "id,location,session_date,whatsapp_number,instagram_link,price_single,min_qty_discount,price_discount,drive_folder_id,total_photos,created_at";
