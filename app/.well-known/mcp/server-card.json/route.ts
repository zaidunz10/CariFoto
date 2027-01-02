import { serverCardPreflight, serverCardResponse } from "@/lib/mcp-card";
import { SITE_URL } from "@/lib/site";

// Alamat yang dicari pemeriksa kesiapan agen dan sebagian klien MCP. Isinya sama dengan
// /api/mcp/server-card.
export function GET(request: Request) {
  return serverCardResponse(request, SITE_URL);
}

export function OPTIONS() {
  return serverCardPreflight();
}
