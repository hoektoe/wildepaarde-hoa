import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "../db/test-database.ts";
import { sendManualEnvelopeNudge } from "../reminders.ts";
import type {
  EmailService,
  TransactionalEmailMessage,
} from "../services/email.ts";
import { issueSigningLink } from "../services/signing-links.ts";
import {
  getCopyableSigningLink,
  settleSigningLinkCopies,
} from "./signing-link-copies.ts";

// Wilde Paarde: the sender can copy a waiting signer's current link, and it
// is the same link the signer was emailed. Run with `npm run test:db`.

process.env.APP_URL ??= "https://sign.example.test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";

const DAY = 24 * 60 * 60;

let database: pg.Pool;
const createdUsers: string[] = [];

before(async () => {
  database = await openTestDatabase();
  globalThis.__signudocPgPool = database;
});

after(async () => {
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.end();
});

async function createSentEnvelope() {
  const userId = randomUUID();
  const envelopeId = randomUUID();
  const signerId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const link = await issueSigningLink({ expiresInSeconds: DAY, issuedAt: now });

  await settleSigningLinkCopies();

  createdUsers.push(userId);
  await database.query(
    `insert into public."user" (id, name, email, role) values ($1, 'Sam Sender', $2, 'user')`,
    [userId, `${userId}@example.test`],
  );
  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at, expires_at
      ) values ($1, $2, 'Lease', 'sent', 'test/x.pdf', 'lease.pdf', 1, 1, $3, $4, $5)
    `,
    [
      envelopeId,
      userId,
      createHash("sha256").update(envelopeId).digest("hex"),
      now - 2 * DAY,
      now + 5 * DAY,
    ],
  );
  await database.query(
    `
      insert into signers (
        id, envelope_id, name, email, sign_order, status,
        signing_token_hash, signing_token_expires_at, last_notified_at
      ) values ($1, $2, 'Riley Recipient', $3, 1, 'notified', $4, $5, $6)
    `,
    [
      signerId,
      envelopeId,
      `${signerId}@example.test`,
      link.tokenHash,
      link.exp,
      now - 2 * DAY,
    ],
  );

  return { envelopeId, link, now, signerId, userId };
}

test("the owner can copy the link the signer was sent", async () => {
  const { envelopeId, link, signerId, userId } = await createSentEnvelope();

  assert.equal(
    await getCopyableSigningLink({ envelopeId, signerId, userId }),
    link.url,
  );
});

test("another sender cannot copy it", async () => {
  const { envelopeId, signerId } = await createSentEnvelope();

  assert.equal(
    await getCopyableSigningLink({
      envelopeId,
      signerId,
      userId: randomUUID(),
    }),
    null,
  );
});

test("after a reminder, the copied link is the one in the reminder email", async () => {
  const { envelopeId, link, signerId, userId } = await createSentEnvelope();
  const sent: TransactionalEmailMessage[] = [];
  const emailService: EmailService = {
    async send(message) {
      sent.push(message);
      return { accepted: [message.to], messageId: "m-1", rejected: [] };
    },
    async sendBatch(messages) {
      return Promise.all(messages.map((message) => this.send(message)));
    },
  };

  await sendManualEnvelopeNudge(
    userId,
    envelopeId,
    { senderEmail: "sam@example.test", senderName: "Sam Sender" },
    { database, emailService },
  );

  await settleSigningLinkCopies();

  const copied = await getCopyableSigningLink({ envelopeId, signerId, userId });

  assert.ok(copied);
  assert.notEqual(copied, link.url);
  assert.equal(sent.length, 1);
  assert.ok(
    JSON.stringify(sent[0]).includes(copied),
    "the reminder email carries the copied link",
  );
});

test("a signer who has signed has no link to copy", async () => {
  const { envelopeId, signerId, userId } = await createSentEnvelope();

  await database.query(
    `update signers set status = 'signed', signing_token_hash = null where id = $1`,
    [signerId],
  );

  assert.equal(
    await getCopyableSigningLink({ envelopeId, signerId, userId }),
    null,
  );
});

test("a link kept alive past its first end by a later deadline can still be copied", async () => {
  const { envelopeId, link, now, signerId, userId } =
    await createSentEnvelope();

  // As if the link were issued long ago and its deadline then moved on:
  // issuing another link must not drop a copy a signer still holds.
  await database.query(
    `update wphoa_signing_link_copies set created_at = $2 where token_hash = $1`,
    [link.tokenHash, now - 30 * DAY],
  );
  await issueSigningLink({ expiresInSeconds: DAY, issuedAt: now });
  await settleSigningLinkCopies();

  assert.equal(
    await getCopyableSigningLink({ envelopeId, signerId, userId }),
    link.url,
  );
});
