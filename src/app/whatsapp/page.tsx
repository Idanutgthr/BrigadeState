import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { WhatsAppApp } from "@/components/WhatsAppApp";

export const dynamic = "force-dynamic";

export default async function WhatsAppPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  let authenticated = false;
  try {
    authenticated = verifySessionToken(token);
  } catch {
    authenticated = false;
  }

  if (!authenticated) {
    redirect("/");
  }

  return <WhatsAppApp />;
}
