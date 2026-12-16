// Wilde Paarde addition (not in upstream SignuDoc): MyEstateLife staff and
// regular visitor documents, for the administrator.
import { notFound } from "next/navigation";

import { EstateLifeView } from "@/components/wphoa/estate-life-view";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  EstateLifeError,
  estateLifeMessage,
  getEstateLifeView,
  type EstateLifeView as View,
} from "@/lib/wphoa/estate-life";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function EstateLifePage({ searchParams }: PageProps) {
  const session = await getAuthSession();

  // MEL trusts this site to name only a verified email: never anyone else.
  if (
    !session ||
    session.user.emailVerified !== true ||
    !(await isAdminUser(session.user.id))
  ) {
    notFound();
  }

  const list = (await searchParams).list;
  const kind = list === "regular" ? "regular" : "staff";
  let initial: View | null = null;
  let initialError: string | null = null;

  try {
    initial = await getEstateLifeView(kind, session.user.email);
  } catch (error) {
    initialError = estateLifeMessage(
      error instanceof EstateLifeError ? error.code : "unavailable",
    );
  }

  return (
    <EstateLifeView
      initial={initial}
      initialError={initialError}
      key={kind}
      kind={kind}
    />
  );
}
