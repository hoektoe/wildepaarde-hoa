// Wilde Paarde addition (not in upstream SignuDoc): MyEstateLife staff and
// regular visitor documents, run by the estate's MEL service
// (myestatelife-ops). The browser work happens there; this site only asks.
//
// MEL_SERVICE_URL   the MEL dashboard's address
// MEL_SERVICE_TOKEN the signing secret it knows as HOA_SERVICE_TOKEN
//
// Each request is signed, so the secret never leaves this server. MEL checks
// the signature, refuses it after a minute, and accepts only the emails on
// its HOA_SERVICE_ACTORS list. The format is in myestatelife-ops
// hosted/dashboard/src/server/service.ts.

export const ESTATE_LIFE_KINDS = ["staff", "regular"] as const;
export type EstateLifeKind = (typeof ESTATE_LIFE_KINDS)[number];

export const ESTATE_LIFE_BATCH_LIMIT = 10;

export function isEstateLifeKind(value: unknown): value is EstateLifeKind {
  return (
    typeof value === "string" &&
    (ESTATE_LIFE_KINDS as readonly string[]).includes(value)
  );
}

export type EstateLifeScan = {
  id: string;
  status: string;
  jobStatus: string;
  mode: string;
  createdAt: string;
  updatedAt: string;
  progress: { approved: number; inspected: number; cached?: number } | null;
  failures: string[];
};

export type EstateLifeRow = {
  record_id: string | null;
  name: string;
  address: string;
  result: string;
  reason: string | null;
  upload?: { jobStatus: string; state: string };
  upload_candidate: boolean;
};

export type EstateLifeView = {
  category: EstateLifeKind;
  scan: {
    latest: EstateLifeScan | null;
    current: EstateLifeScan | null;
  };
  rows: EstateLifeRow[];
  busy: boolean;
};

export class EstateLifeError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const messages: Record<string, string> = {
  "access-denied":
    "Your email is not on the MEL dashboard's member list. Ask its administrator to add you.",
  "not-configured": "MyEstateLife is not connected yet.",
  "previous-workflow-requires-review":
    "Someone selected already has a saved upload. Check them in the MEL dashboard.",
  "selection-not-upload-candidate":
    "The list changed. Refresh and select again.",
  "selection-source-is-not-current":
    "A newer check finished. Refresh and select again.",
  "rate-limited": "Too many requests. Try again in a minute.",
  "shared-account-busy":
    "MyEstateLife is busy with another run. Try again in a minute.",
  unavailable: "MyEstateLife could not be reached. Try again in a minute.",
};

export function estateLifeMessage(code: string): string {
  return messages[code] ?? messages.unavailable;
}

function config() {
  const url = process.env.MEL_SERVICE_URL?.replace(/\/+$/, "");
  const token = process.env.MEL_SERVICE_TOKEN;

  if (!url || !token) {
    throw new EstateLifeError(503, "not-configured");
  }

  return { token, url };
}

export function estateLifeConfigured(): boolean {
  return !!(process.env.MEL_SERVICE_URL && process.env.MEL_SERVICE_TOKEN);
}

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/** The x-estate-* headers MEL expects. */
export async function signEstateLifeRequest(
  secret: string,
  request: {
    actor: string;
    body: string;
    method: string;
    path: string;
    timestamp: number;
  },
): Promise<Record<string, string>> {
  const timestamp = String(request.timestamp);
  const bodyHash = hex(
    await crypto.subtle.digest("SHA-256", encoder.encode(request.body)),
  );
  const message = [
    "v1",
    request.method,
    request.path,
    request.actor,
    timestamp,
    bodyHash,
  ].join("\n");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"],
  );

  return {
    "x-estate-actor": request.actor,
    "x-estate-signature": hex(
      await crypto.subtle.sign("HMAC", key, encoder.encode(message)),
    ),
    "x-estate-timestamp": timestamp,
  };
}

async function call<T>(
  path: string,
  actorEmail: string,
  init: { body?: unknown; method?: "GET" | "POST" } = {},
): Promise<T> {
  const { token, url } = config();
  const target = new URL(`${url}/api/service${path}`);
  const method = init.method ?? "GET";
  const body = init.body === undefined ? "" : JSON.stringify(init.body);
  let response: Response;

  try {
    const signature = await signEstateLifeRequest(token, {
      actor: actorEmail.trim().toLowerCase(),
      body,
      method,
      path: target.pathname + target.search,
      timestamp: Math.floor(Date.now() / 1000),
    });

    response = await fetch(target, {
      body: body || undefined,
      cache: "no-store",
      headers: {
        ...signature,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new EstateLifeError(503, "unavailable");
  }

  const payload = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;

  if (!response.ok || !payload) {
    throw new EstateLifeError(
      [403, 409, 429].includes(response.status) ? response.status : 503,
      response.status === 403
        ? "access-denied"
        : (payload?.error ?? "unavailable"),
    );
  }

  return payload;
}

export async function getEstateLifeView(
  kind: EstateLifeKind,
  actorEmail: string,
): Promise<EstateLifeView> {
  const view = await call<EstateLifeView>(`/scans/${kind}`, actorEmail);

  return {
    busy: view.busy,
    category: view.category,
    rows: view.rows.map((row) => ({
      address: row.address,
      name: row.name,
      reason: row.reason,
      record_id: row.record_id,
      result: row.result,
      upload: row.upload
        ? { jobStatus: row.upload.jobStatus, state: row.upload.state }
        : undefined,
      upload_candidate: row.upload_candidate,
    })),
    scan: { current: view.scan.current, latest: view.scan.latest },
  };
}

export async function startEstateLifeScan(
  kind: EstateLifeKind,
  mode: "hard" | "soft",
  actorEmail: string,
): Promise<{ id: string }> {
  return call(`/scans/${kind}/${mode}`, actorEmail, { method: "POST" });
}

/** Upload only: MEL's notification sends stay off until the estate turns them on there. */
export async function saveEstateLifeDocuments(
  kind: EstateLifeKind,
  scanId: string,
  recordIds: string[],
  actorEmail: string,
): Promise<{ id: string }> {
  return call("/uploads", actorEmail, {
    body: {
      kind,
      notifications: false,
      recordIds,
      requestId: crypto.randomUUID(),
      scanId,
    },
    method: "POST",
  });
}
