import { serverCardPreflight, serverCardResponse } from "@/lib/mcp-card";
import { SITE_URL } from "@/lib/site";

// Lokasi bawaan Server Card menurut spesifikasinya: <alamat server MCP>/server-card.
export function GET(request: Request) {
  return serverCardResponse(request, SITE_URL);
}

export function OPTIONS() {
  return serverCardPreflight();
}
