import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { BrigadeApp } from "@/components/BrigadeApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  let initialAuthenticated = false;
  try {
    initialAuthenticated = verifySessionToken(token);
  } catch {
    initialAuthenticated = false;
  }

  return <BrigadeApp initialAuthenticated={initialAuthenticated} />;
}
