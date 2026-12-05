import cards from "@/data/christmas-cards.json";
import { christmasContentAvailable } from "@/lib/data/christmas-season";

export function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (!christmasContentAvailable())
    return new Response(null, { status: 404, headers });
  return Response.json(cards, { headers });
}
