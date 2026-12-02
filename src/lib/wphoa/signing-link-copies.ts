// Wilde Paarde addition (not in upstream SignuDoc).
//
// SignuDoc stores only a hash of each signing link, so a link cannot be
// shown again after the email goes out. This keeps a sealed copy of every
// link as it is issued, so the sender can copy a waiting signer's current
// link from the envelope page. The emailed link and the copied one are the
// same link: nothing is rotated or re-sent.

import { waitUntil } from "@vercel/functions";

import { getDb, type DbExecutor } from "../db/connection.ts";
import {
  decryptPrivateKey,
  encryptPrivateKey,
  secretKeyFor,
} from "../services/seal-identity.ts";
import { getEnv, type EnvSource } from "../utils/env.ts";

const SEAL_CONTEXT = "wphoa/signing-link-copy/v1";

function sealKey(env: EnvSource) {
  return secretKeyFor(SEAL_CONTEXT, env);
}

/**
 * Keeps a sealed copy of a link just issued. Never throws: a failure only
 * means the sender cannot copy this link, and signing must not depend on it.
 */
export async function rememberSigningLink(
  link: { token: string; tokenHash: string },
  {
    database,
    env = process.env,
  }: { database?: DbExecutor; env?: EnvSource } = {},
): Promise<void> {
  try {
    const db = database ?? getDb();
    const now = Math.floor(Date.now() / 1000);

    await db.query(
      `
        with gone as (
          -- A day's grace: a link is saved on its signer only after this
          -- copy is written, sometimes in a transaction still open.
          delete from wphoa_signing_link_copies c
          where c.created_at < $3 - 86400
            and not exists (
              select 1 from signers s where s.signing_token_hash = c.token_hash
            )
        )
        insert into wphoa_signing_link_copies (token_hash, sealed_token, created_at)
        values ($1, $2, $3)
        on conflict (token_hash) do nothing
      `,
      [link.tokenHash, encryptPrivateKey(link.token, sealKey(env)), now],
    );
  } catch (error) {
    console.error("Could not keep a copy of a signing link:", error);
  }
}

const pendingCopies = new Set<Promise<void>>();

/**
 * Starts keeping a copy of a link just issued, without waiting for it. Links
 * are often issued inside a transaction, which must not wait on a write made
 * on another connection. On Vercel the function stays up until it is done.
 */
export function keepSigningLinkCopy(
  link: { token: string; tokenHash: string },
  options: { env?: EnvSource } = {},
): void {
  const pending = rememberSigningLink(link, options).finally(() => {
    pendingCopies.delete(pending);
  });

  pendingCopies.add(pending);

  try {
    waitUntil(pending);
  } catch {
    // Not running on Vercel: nothing to keep alive.
  }
}

/** For tests: resolves once every copy started so far is written. */
export async function settleSigningLinkCopies(): Promise<void> {
  await Promise.all([...pendingCopies]);
}

/**
 * The current signing link of a signer whose turn it is, on a sent envelope
 * the user owns. Null when there is none to copy: the signer is not waiting,
 * the link has expired, or it was issued before copies were kept.
 */
export async function getCopyableSigningLink(
  {
    envelopeId,
    signerId,
    userId,
  }: { envelopeId: string; signerId: string; userId: string },
  {
    database = getDb(),
    env = process.env,
    nowUnixTimestamp = Math.floor(Date.now() / 1000),
  }: {
    database?: DbExecutor;
    env?: EnvSource;
    nowUnixTimestamp?: number;
  } = {},
): Promise<string | null> {
  const result = await database.query<{ sealedToken: string }>(
    `
      select c.sealed_token as "sealedToken"
      from signers s
      join envelopes e on e.id = s.envelope_id
      join wphoa_signing_link_copies c on c.token_hash = s.signing_token_hash
      where s.id = $1
        and s.envelope_id = $2
        and e.user_id = $3
        and e.status = 'sent'
        and e.delivery <> 'embedded'
        and s.status = 'notified'
        and s.signing_token_expires_at > $4
        and (e.expires_at is null or e.expires_at > $4)
    `,
    [signerId, envelopeId, userId, nowUnixTimestamp],
  );
  const sealed = result.rows[0]?.sealedToken;
  const token = sealed ? decryptPrivateKey(sealed, sealKey(env)) : null;

  if (!token) {
    return null;
  }

  const appUrl = getEnv(env).appUrl;

  return appUrl ? new URL(`/sign/${token}`, appUrl).toString() : null;
}
