import { NextResponse, type NextRequest } from "next/server";

// Home page only (see matcher). AI agents that ask for Markdown get the /llms.txt summary
// instead of the HTML page, and every response points to that summary with a Link header
// (RFC 8288) so agents can find it. Vary: Accept keeps caches from mixing the two.
const LINK_HEADER =
  '</llms.txt>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"; type="text/markdown", </sitemap.xml>; rel="sitemap"';

function wantsMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const types = accept.split(",").map((part) => part.split(";")[0].trim().toLowerCase());
  const markdownIndex = types.indexOf("text/markdown");
  if (markdownIndex === -1) return false;
  // Browsers never send text/markdown; an agent that lists it ahead of HTML prefers it.
  const htmlIndex = types.indexOf("text/html");
  return htmlIndex === -1 || markdownIndex < htmlIndex;
}

export function proxy(request: NextRequest) {
  const response = wantsMarkdown(request.headers.get("accept"))
    ? NextResponse.rewrite(new URL("/llms.txt", request.url))
    : NextResponse.next();

  response.headers.set("Link", LINK_HEADER);
  response.headers.append("Vary", "Accept");
  return response;
}

export const config = {
  matcher: "/",
};
