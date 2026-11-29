import type { LayoutData } from "./layout";

export interface ProjectSnapshot {
  markdown_source: string;
  revision: number;
  layout_data: LayoutData;
}

export interface SaveProject {
  markdown_source: string;
  layout_data: LayoutData;
  base_revision: number;
}

export class ProjectRequestError extends Error {
  constructor(
    public readonly status: number | null,
    public readonly detail: unknown = null,
    public readonly revision?: number,
    public readonly isJson = true,
    public readonly code?: string,
  ) {
    super(status === null ? "Could not reach the server."
      : isJson ? `Project request failed (${status}).`
      : `The server returned an unexpected response (${status}).`);
    this.name = "ProjectRequestError";
  }

  static fromJson(status: number, body: { detail?: unknown; revision?: unknown; code?: unknown } | null) {
    return new ProjectRequestError(status, body?.detail ?? body,
      typeof body?.revision === "number" ? body.revision : undefined, true,
      typeof body?.code === "string" ? body.code : undefined);
  }
}

export function isMembershipDenied(error: unknown): boolean {
  return error instanceof ProjectRequestError && error.status === 403 &&
    error.code === "not_team_member";
}

async function projectRequest<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { mode: "same-origin", credentials: "same-origin", ...init });
  } catch {
    throw new ProjectRequestError(null);
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new ProjectRequestError(response.status, null, undefined, false);
  }
  let body;
  try { body = await response.json(); }
  catch { throw new ProjectRequestError(response.status, null, undefined, false); }
  if (!response.ok) throw ProjectRequestError.fromJson(response.status, body);
  return body as T;
}

export function openProject(url: string): Promise<ProjectSnapshot> {
  return projectRequest(url, { method: "GET", headers: { Accept: "application/json" } });
}

export function saveProject(url: string, csrf: string, body: SaveProject): Promise<{ revision: number }> {
  return projectRequest(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf, Accept: "application/json" },
    body: JSON.stringify(body),
  });
}
