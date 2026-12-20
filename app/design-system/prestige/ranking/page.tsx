import { notFound } from "next/navigation";
import "@/styles/leaderboard.css";
import RankingDemo from "./demo";
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <RankingDemo />;
}
