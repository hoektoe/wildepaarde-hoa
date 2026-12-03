// Wilde Paarde addition (not in upstream SignuDoc): the current signing link
// of a waiting signer, for the sender to copy and pass on by hand.
import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { logRouteError } from "@/lib/security/logging";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { getCopyableSigningLink } from "@/lib/wphoa/signing-link-copies";

type SigningLinkRouteContext = {
  params: Promise<{
    id: string;
    signerId: string;
  }>;
};

const noStore = { "cache-control": "private, no-store" };

export async function GET(request: Request, context: SigningLinkRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id, signerId } = await context.params;
  const rateLimitResponse = await applyRateLimit({
    category: "wphoa_signing_link_copy",
    key: buildRateLimitKey(["wphoa-signing-link-copy", session.user.id, id]),
    limit: 120,
    request,
    userId: session.user.id,
    windowMs: 60 * 60 * 1000,
  });

  if (rateLimitResponse) {
    rateLimitResponse.headers.set("cache-control", "private, no-store");
    return rateLimitResponse;
  }

  try {
    const url = await getCopyableSigningLink({
      envelopeId: id,
      signerId,
      userId: session.user.id,
    });

    if (!url) {
      return NextResponse.json(
        {
          error:
            "No link to copy yet. Try again in a moment. Envelopes sent before Copy link was added have none: a reminder sends a new link you can then copy.",
        },
        { headers: noStore, status: 404 },
      );
    }

    return NextResponse.json({ url }, { headers: noStore, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "wphoa_signing_link_copy_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while reading a signing link.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Unable to get the signing link." },
      { headers: noStore, status: 500 },
    );
  }
}
