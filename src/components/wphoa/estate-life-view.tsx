"use client";

// Wilde Paarde addition (not in upstream SignuDoc): one MyEstateLife list,
// its document results, a check, and saving missing documents.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import { Checkbox } from "@/components/ui/checkbox";
import type {
  EstateLifeKind,
  EstateLifeRow,
  EstateLifeView as View,
} from "@/lib/wphoa/estate-life";

const BATCH_LIMIT = 10;

const kinds: { kind: EstateLifeKind; label: string }[] = [
  { kind: "staff", label: "Staff" },
  { kind: "regular", label: "Regular visitors" },
];

type Status = "saved" | "missing" | "check" | "pending" | "working";
type Filter = "all" | Exclude<Status, "working">;

const statusLabels: Record<Status, string> = {
  check: "Check",
  missing: "Missing",
  pending: "Not approved",
  saved: "Saved",
  working: "Working",
};

const statusPills: Record<Status, string> = {
  check: "pill-warning",
  missing: "pill-danger",
  pending: "pill-neutral",
  saved: "pill-success",
  working: "pill-accent",
};

const filterLabels: Record<Filter, string> = {
  all: "All",
  check: "Check",
  missing: "Missing",
  pending: "Not approved",
  saved: "Saved",
};

const active = (status: string | undefined) =>
  status === "queued" || status === "running";

function statusOf(row: EstateLifeRow): Status {
  if (active(row.upload?.jobStatus)) return "working";
  switch (row.result) {
    case "present":
      return "saved";
    case "missing":
      return "missing";
    case "needs-attention":
      return "check";
    case "queued":
    case "checking":
      return "working";
    default:
      return "pending";
  }
}

const when = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  timeZone: "Africa/Johannesburg",
});

async function send(kind: EstateLifeKind, body: object) {
  const response = await fetch(`/api/wphoa/estate-life/${kind}`, {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;

  if (!response.ok) {
    throw new Error(payload?.error ?? "Something went wrong. Try again.");
  }
}

export function EstateLifeView({
  initial,
  initialError,
  kind,
}: {
  initial: View | null;
  initialError: string | null;
  kind: EstateLifeKind;
}) {
  const [view, setView] = useState(initial);
  const [error, setError] = useState(initialError);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<"soft" | "hard" | "save" | null>(null);

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/wphoa/estate-life/${kind}`, {
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => null)) as
      (View & { error?: string }) | null;

    if (!response.ok || !payload) {
      setError(payload?.error ?? "MyEstateLife could not be reached.");
      return;
    }

    setError(null);
    setView(payload);
  }, [kind]);

  const latest = view?.scan.latest ?? null;
  const running =
    active(latest?.jobStatus) ||
    !!view?.rows.some((row) => active(row.upload?.jobStatus));

  // Follow a check or a save until it finishes; nothing polls when idle.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(timer);
  }, [running, refresh]);

  const rows = useMemo(() => view?.rows ?? [], [view]);
  const counts = useMemo(() => {
    const result: Record<Status, number> = {
      check: 0,
      missing: 0,
      pending: 0,
      saved: 0,
      working: 0,
    };
    for (const row of rows) result[statusOf(row)] += 1;
    return result;
  }, [rows]);
  const shown =
    filter === "all" ? rows : rows.filter((row) => statusOf(row) === filter);
  const filters = (
    ["all", "missing", "check", "saved", "pending"] as const
  ).filter(
    (option) => option === "all" || counts[option] > 0 || option === filter,
  );

  async function act(next: "soft" | "hard" | "save") {
    setPending(next);
    setError(null);

    try {
      if (next === "save") {
        await send(kind, {
          action: "save",
          recordIds: [...selected],
          scanId: view?.scan.current?.id,
        });
        setSelected(new Set());
      } else {
        await send(kind, { action: "scan", mode: next });
      }
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(null);
    }
  }

  function toggle(recordId: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked && next.size < BATCH_LIMIT) next.add(recordId);
      else next.delete(recordId);
      return next;
    });
  }

  const blocked = running || !!view?.busy || pending !== null;
  const progress = latest?.progress;
  const saving = rows.filter((row) => active(row.upload?.jobStatus)).length;
  const statusLine = active(latest?.jobStatus)
    ? progress
      ? `Checking ${progress.inspected} of ${progress.approved}`
      : "Starting check"
    : saving
      ? `Saving ${saving} ${saving === 1 ? "document" : "documents"}`
      : latest
        ? `${latest.status === "completed" ? "Checked" : `Check ${latest.status}`} ${when.format(new Date(latest.updatedAt))}`
        : "Not checked yet";
  const selectable = (row: EstateLifeRow) =>
    !!row.record_id && row.upload_candidate && !running;
  const gutter = shown.some(selectable);

  return (
    <div className="space-y-5">
      <div
        className="panel flex flex-col gap-5 px-6 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-7"
        data-animate="enter"
      >
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-[clamp(1.625rem,3vw,2rem)] font-extrabold leading-[1.15] tracking-[-0.03em] text-(--fg)">
            Estate Life
          </h1>
          {view ? (
            <p
              aria-live="polite"
              className="flex items-center gap-2 text-[0.9375rem] leading-6 text-(--secondary)"
            >
              {running ? (
                <span
                  aria-hidden="true"
                  className="inline-flex size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
                />
              ) : null}
              {statusLine}
            </p>
          ) : null}
        </div>
        {view ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <ShellButton
              disabled={blocked}
              loading={pending === "hard"}
              onClick={() => void act("hard")}
              variant="secondary"
            >
              Recheck all
            </ShellButton>
            <ShellButton
              disabled={blocked}
              loading={pending === "soft"}
              onClick={() => void act("soft")}
            >
              Check documents
            </ShellButton>
          </div>
        ) : null}
      </div>

      <nav aria-label="List" className="segmented self-start">
        {kinds.map((option) => (
          <Link
            aria-current={option.kind === kind ? "page" : undefined}
            className="segmented-item min-h-11"
            data-active={option.kind === kind}
            href={
              option.kind === "staff"
                ? "/estate-life"
                : "/estate-life?list=regular"
            }
            key={option.kind}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {error ? (
        <div
          className="rounded-2xl bg-(--danger-soft) px-5 py-4 text-sm font-semibold text-(--danger)"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {view ? (
        <section
          aria-label={kinds.find((option) => option.kind === kind)?.label}
          className="panel overflow-hidden"
          data-animate="enter"
          data-animate-delay="1"
        >
          {rows.length > 0 ? (
            <div className="flex flex-col gap-3 border-b border-(--border) px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div aria-label="Show" className="segmented" role="group">
                {filters.map((option) => (
                  <button
                    aria-pressed={option === filter}
                    className="segmented-item min-h-11 gap-1.5"
                    key={option}
                    onClick={() => setFilter(option)}
                    type="button"
                  >
                    {filterLabels[option]}
                    <span className="tabular-nums text-(--tertiary)">
                      {option === "all" ? rows.length : counts[option]}
                    </span>
                  </button>
                ))}
              </div>
              {selected.size > 0 ? (
                <ShellButton
                  disabled={blocked}
                  loading={pending === "save"}
                  onClick={() => void act("save")}
                >
                  Save {selected.size}{" "}
                  {selected.size === 1 ? "document" : "documents"}
                </ShellButton>
              ) : null}
            </div>
          ) : null}

          {shown.length === 0 ? (
            <p className="px-6 py-14 text-center text-[0.9375rem] text-(--secondary)">
              {rows.length === 0 ? "No results yet." : "Nobody here."}
            </p>
          ) : (
            <ul className="divide-y divide-(--border)">
              {shown.map((row, index) => {
                const status = statusOf(row);
                const id = row.record_id;
                return (
                  <li
                    className="flex min-h-16 items-center gap-4 px-4 py-3 transition-colors hover:bg-(--surface) sm:px-6"
                    key={id ?? `${row.name}-${index}`}
                  >
                    {gutter ? (
                      <span className="flex size-11 shrink-0 items-center justify-center">
                        {selectable(row) && id ? (
                          <Checkbox
                            aria-label={`Select ${row.name}`}
                            checked={selected.has(id)}
                            disabled={
                              !selected.has(id) && selected.size >= BATCH_LIMIT
                            }
                            onCheckedChange={(checked) =>
                              toggle(id, checked === true)
                            }
                          />
                        ) : null}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem] font-bold text-(--fg)">
                        {row.name}
                      </span>
                      <span className="block truncate text-sm text-(--tertiary)">
                        {row.address}
                      </span>
                    </span>
                    <span className={`pill ${statusPills[status]}`}>
                      {status === "working" && row.upload
                        ? "Saving"
                        : statusLabels[status]}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
