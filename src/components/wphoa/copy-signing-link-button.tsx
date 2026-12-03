"use client";

// Wilde Paarde addition (not in upstream SignuDoc): copies a waiting
// signer's current signing link, to pass on by hand (WhatsApp).

import { CheckIcon, LinkIcon } from "lucide-react";
import { useState } from "react";

type State =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "copied" }
  | { kind: "error"; message: string }
  | { kind: "manual"; url: string };

async function fetchLink(envelopeId: string, signerId: string) {
  const response = await fetch(
    `/api/envelopes/${encodeURIComponent(envelopeId)}/signers/${encodeURIComponent(signerId)}/link`,
    { cache: "no-store" },
  );
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    url?: string;
  } | null;

  if (!response.ok || !payload?.url) {
    throw new Error(payload?.error ?? "Unable to get the signing link.");
  }

  return payload.url;
}

export function CopySigningLinkButton({
  envelopeId,
  signerId,
}: {
  envelopeId: string;
  signerId: string;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });

  async function handleCopy() {
    setState({ kind: "busy" });

    const link = fetchLink(envelopeId, signerId);

    try {
      // Safari only allows a clipboard write started in the click itself,
      // so the write is handed the pending link rather than awaiting it.
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": link.then(
            (url) => new Blob([url], { type: "text/plain" }),
          ),
        }),
      ]);
      setState({ kind: "copied" });
      window.setTimeout(() => setState({ kind: "idle" }), 2500);
    } catch {
      try {
        const url = await link;

        try {
          await navigator.clipboard.writeText(url);
          setState({ kind: "copied" });
          window.setTimeout(() => setState({ kind: "idle" }), 2500);
        } catch {
          setState({ kind: "manual", url });
        }
      } catch (error) {
        setState({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to get the signing link.",
        });
      }
    }
  }

  return (
    <>
      <button
        className="btn-quiet inline-flex items-center gap-1.5"
        disabled={state.kind === "busy"}
        onClick={() => void handleCopy()}
        type="button"
      >
        {state.kind === "copied" ? (
          <CheckIcon
            aria-hidden="true"
            className="size-3.5"
            strokeWidth={2.4}
          />
        ) : (
          <LinkIcon aria-hidden="true" className="size-3.5" strokeWidth={2.4} />
        )}
        {state.kind === "copied" ? "Copied" : "Copy link"}
      </button>
      {state.kind === "error" ? (
        <p
          className="basis-full text-xs sm:max-w-56 sm:basis-auto text-(--danger) sm:text-right"
          role="alert"
        >
          {state.message}
        </p>
      ) : null}
      {state.kind === "manual" ? (
        <input
          aria-label="Signing link"
          className="basis-full rounded border px-2 py-1 text-xs sm:w-56 sm:basis-auto"
          onFocus={(event) => event.target.select()}
          readOnly
          value={state.url}
        />
      ) : null}
    </>
  );
}
