// Wilde Paarde addition (not in upstream SignuDoc): the Estate Life page's
// reads and actions, for the administrator only, passed on to the MEL service.
import { NextResponse } from "next/server";

import { requireAdminSession } from "@/lib/auth/admin";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import {
  ESTATE_LIFE_BATCH_LIMIT,
  EstateLifeError,
  estateLifeMessage,
  getEstateLifeView,
  isEstateLifeKind,
  saveEstateLifeDocuments,
  startEstateLifeScan,
} from "@/lib/wphoa/estate-life";

type RouteContext = { params: Promise<{ kind: string }> };

const noStore = { "cache-control": "private, no-store" };

function failure(error: unknown) {
  const known = error instanceof EstateLifeError ? error : null;

  return NextResponse.json(
    { error: estateLifeMessage(known?.code ?? "unavailable") },
    { headers: noStore, status: known?.status ?? 503 },
  );
}

export async function GET(request: Request, context: RouteContext) {
  const session = await requireAdminSession(request);

  if (session instanceof Response) {
    return session;
  }

  const { kind } = await context.params;

  if (!isEstateLifeKind(kind)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  try {
    return NextResponse.json(
      await getEstateLifeView(kind, session.user.email),
      { headers: noStore },
    );
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const session = await requireAdminSession(request);

  if (session instanceof Response) {
    return session;
  }

  const { kind } = await context.params;

  if (!isEstateLifeKind(kind)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const limited = await applyRateLimit({
    category: "wphoa_estate_life",
    key: buildRateLimitKey(["wphoa-estate-life", session.user.id]),
    limit: 60,
    request,
    userId: session.user.id,
    windowMs: 60 * 60 * 1000,
  });

  if (limited) {
    limited.headers.set("cache-control", "private, no-store");
    return limited;
  }

  // JSON only: a cross-site form cannot send it without a preflight.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    mode?: unknown;
    recordIds?: unknown;
    scanId?: unknown;
  } | null;

  try {
    if (
      body?.action === "scan" &&
      (body.mode === "soft" || body.mode === "hard")
    ) {
      return NextResponse.json(
        await startEstateLifeScan(kind, body.mode, session.user.email),
        { headers: noStore, status: 202 },
      );
    }

    const recordIds = body?.recordIds;

    if (
      body?.action === "save" &&
      typeof body.scanId === "string" &&
      Array.isArray(recordIds) &&
      recordIds.length > 0 &&
      recordIds.length <= ESTATE_LIFE_BATCH_LIMIT &&
      recordIds.every((id) => typeof id === "string" && id.length <= 128)
    ) {
      return NextResponse.json(
        await saveEstateLifeDocuments(
          kind,
          body.scanId,
          recordIds as string[],
          session.user.email,
        ),
        { headers: noStore, status: 202 },
      );
    }
  } catch (error) {
    return failure(error);
  }

  return NextResponse.json({ error: "Invalid request." }, { status: 400 });
}
