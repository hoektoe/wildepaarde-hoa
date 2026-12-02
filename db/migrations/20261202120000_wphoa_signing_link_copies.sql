-- Wilde Paarde addition (not in upstream SignuDoc).
-- A sealed copy of each signing link SignuDoc issues, so the sender can copy
-- a waiting signer's current link from the envelope page and pass it on by
-- hand (WhatsApp). Only the signer's signing_token_hash decides whether a
-- link opens anything; a row here is useful only while its hash is still
-- that signer's current one. Sealed with a key derived from
-- BETTER_AUTH_SECRET. A row is dropped a day after it was written once no
-- signer holds its hash any more (a deadline change can keep a link alive
-- past the end it was issued with, so expiry alone is not enough).

create table if not exists public.wphoa_signing_link_copies (
  token_hash text primary key,
  sealed_token text not null,
  created_at bigint not null
);

create index if not exists idx_wphoa_signing_link_copies_created_at
  on public.wphoa_signing_link_copies(created_at);
