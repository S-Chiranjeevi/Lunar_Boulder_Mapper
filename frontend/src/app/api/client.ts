import type {
  ImageListResponse,
  ImageMetadata,
  ImageUploadResponse,
  JobCreateRequest,
  JobCreateResponse,
  JobResultsResponse,
  JobStatusResponse,
} from '../types/contracts';
import { prepareUploadPayload } from '../utils/imageUploadPrep';

const API_URL_STORAGE_KEY = 'moonsafe_api_base_url';

export const DEFAULT_HEALTH_TIMEOUT_MS = 10_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_UPLOAD_TIMEOUT_MS = 60_000;

export const MOONSAFE_API_ROUTES = [
  'GET  /health',
  'POST /api/images',
  'GET  /api/images',
  'GET  /api/images/{image_id}',
  'GET /api/images/{image_id}/preview',
  'POST /api/jobs',
  'GET  /api/jobs',
  'GET  /api/jobs/{job_id}',
  'GET  /api/jobs/{job_id}/results',
  'PATCH /api/jobs/{job_id}/thresholds',
] as const;

export type ApiConnectionStatus = 'checking' | 'reachable' | 'unavailable';

export type ApiErrorKind =
  | 'timeout'
  | 'mixed_content'
  | 'network_or_cors'
  | 'http_error'
  | 'invalid_response'
  | 'invalid_url'
  | 'aborted'
  | 'unknown';

export interface ApiErrorMetadata {
  kind?: ApiErrorKind;
  endpoint?: string;
  details?: unknown;
  rawDetail?: string;
  timedOut?: boolean;
  elapsedMs?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly kind: ApiErrorKind;
  readonly endpoint?: string;
  readonly details?: unknown;
  readonly rawDetail?: string;
  readonly timedOut: boolean;
  readonly elapsedMs?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    meta?: ApiErrorMetadata,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.kind = meta?.kind ?? (status > 0 ? 'http_error' : 'unknown');
    this.endpoint = meta?.endpoint;
    this.details = meta?.details;
    this.rawDetail = meta?.rawDetail;
    this.timedOut = Boolean(meta?.timedOut);
    this.elapsedMs = meta?.elapsedMs;
  }
}

export interface ApiHealthResponse {
  status: string;
  screening_only?: boolean;
  [key: string]: unknown;
}

export interface ApiConnectionDiagnostics {
  status: ApiConnectionStatus;
  ok: boolean;
  baseUrl: string;
  endpoint: string;
  checkedAt: string;
  latencyMs: number | null;
  httpStatus: number | null;
  screeningOnly: boolean | null;
  summary: string;
  guidance?: string;
  errorKind?: ApiErrorKind;
  technicalDetail?: string;
  timedOut?: boolean;
}

export interface ApiUrlValidation {
  valid: boolean;
  normalized: string;
  error?: string;
  mixedContentWarning: boolean;
  pathWarning?: string;
  parsedOrigin?: string;
}

export interface BackendJobErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export interface BackendJobStatusFields {
  stage?: 'queued' | 'detect' | 'geospatial' | 'risk_grid' | 'done' | 'failed' | string;
  started_at?: string | null;
  completed_at?: string | null;
  require_georeferencing?: boolean;
  threshold_config?: {
    threshold_profile?: 'lander' | 'rover' | 'custom';
    cell_size_m?: number;
    caution_boulder_size_m?: number;
    unsafe_boulder_size_m?: number;
    caution_boulder_count?: number;
    unsafe_boulder_count?: number;
    min_valid_coverage?: number;
    validated?: boolean;
    illustrative_default?: boolean;
    notes?: string;
  };
  screening_only?: boolean;
  poll_url?: string;
  results_url?: string;
}

export interface FormattedBackendError {
  summary: string;
  code?: string;
  status?: number;
  kind?: ApiErrorKind;
  timedOut: boolean;
  technicalDetail: string | null;
}

export interface UploadImagePayload {
  file: File;
  manifest?: File | null;
  sourceImageId?: string;
  gsdXMPerPx?: string;
  gsdYMPerPx?: string;
  coverage?: 'valid' | 'partial' | 'missing' | '';
}

function normalizeBaseUrl(raw: string | undefined | null): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

export function getEnvApiBaseUrl(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_API_BASE_URL;
  return normalizeBaseUrl(envBase);
}

export function hasCustomApiBaseUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(API_URL_STORAGE_KEY);
    return stored !== null && stored.trim() !== '';
  } catch {
    return false;
  }
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(API_URL_STORAGE_KEY);
      if (stored !== null && stored.trim()) {
        return normalizeBaseUrl(stored);
      }
    } catch {
      // Ignore storage access restrictions.
    }
  }
  return getEnvApiBaseUrl();
}

export function setApiBaseUrl(url: string): string {
  const normalized = normalizeBaseUrl(url);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(API_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(API_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }
  return normalized;
}

export function buildApiEndpoint(path: string, baseUrlOverride?: string): string {
  const base = baseUrlOverride !== undefined ? normalizeBaseUrl(baseUrlOverride) : getApiBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${cleanPath}` : cleanPath;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function validateApiBaseUrl(rawUrl: string): ApiUrlValidation {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) {
    return {
      valid: true,
      normalized: '',
      mixedContentWarning: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      valid: false,
      normalized,
      mixedContentWarning: false,
      error: 'Enter a valid URL starting with https:// or http:// (or leave blank for same-origin).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized,
      mixedContentWarning: false,
      error: 'Backend URL must use https:// or http://.',
    };
  }

  const pageIsHttps =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const mixedContentWarning =
    pageIsHttps && parsed.protocol === 'http:' && !isLocalHostname(parsed.hostname);

  const hasNonRootPath = parsed.pathname !== '' && parsed.pathname !== '/';
  const pathWarning = hasNonRootPath
    ? 'Usually this should be only the backend origin (without a trailing /api or /health path).'
    : undefined;

  return {
    valid: true,
    normalized,
    mixedContentWarning,
    pathWarning,
    parsedOrigin: parsed.origin,
  };
}

function buildCorsHint(): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return 'Ensure MOONSAFE_CORS_ORIGINS on the FastAPI backend allows your frontend origin.';
  }
  return `Ensure the FastAPI backend allows CORS requests from ${window.location.origin} (MOONSAFE_CORS_ORIGINS).`;
}

function formatSecondsLabel(ms: number): string {
  const secs = Math.max(1, Math.round(ms / 1000));
  return `${secs}s`;
}

interface RequestOptions {
  timeoutMs?: number;
  baseUrlOverride?: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  baseUrlForDiag?: string,
): Promise<{ response: Response; elapsedMs: number }> {
  const controller = new AbortController();
  const externalSignal = init?.signal;
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ApiError('Request was cancelled before it was sent.', 0, 'aborted', {
        kind: 'aborted',
        endpoint: url,
      });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const timerId =
    timeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      response,
      elapsedMs: Math.max(1, Math.round(finishedAt - startedAt)),
    };
  } catch (err) {
    const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsedMs = Math.max(1, Math.round(finishedAt - startedAt));
    const rawMessage = err instanceof Error ? err.message : 'Network error';

    if (timedOut && !externalSignal?.aborted) {
      throw new ApiError(
        `MoonSafe API has not responded yet (no response after ${formatSecondsLabel(timeoutMs)}).`,
        0,
        'request_timeout',
        {
          kind: 'timeout',
          endpoint: url,
          rawDetail: rawMessage,
          timedOut: true,
          elapsedMs,
        },
      );
    }

    if (externalSignal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new ApiError('Request was cancelled.', 0, 'aborted', {
        kind: 'aborted',
        endpoint: url,
        rawDetail: rawMessage,
        elapsedMs,
      });
    }

    const validation = validateApiBaseUrl(baseUrlForDiag ?? getApiBaseUrl());
    const kind: ApiErrorKind = validation.mixedContentWarning
      ? 'mixed_content'
      : 'network_or_cors';

    throw new ApiError(
      kind === 'mixed_content'
        ? 'Blocked by browser HTTPS security policy: use an https:// FastAPI URL from this HTTPS page.'
        : 'Unable to reach the MoonSafe FastAPI backend.',
      0,
      kind === 'mixed_content' ? 'mixed_content' : 'network_error',
      {
        kind,
        endpoint: url,
        rawDetail: `${rawMessage}. ${buildCorsHint()}`,
        elapsedMs,
      },
    );
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  options?: RequestOptions,
): Promise<T> {
  const url = buildApiEndpoint(path, options?.baseUrlOverride);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const { response, elapsedMs } = await fetchWithTimeout(
    url,
    init,
    timeoutMs,
    options?.baseUrlOverride,
  );

  const contentType = response.headers.get('content-type') ?? '';
  const isJsonContentType = contentType.toLowerCase().includes('application/json');
  const body = isJsonContentType ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const errorObj =
      body && typeof body === 'object' && 'error' in body && body.error && typeof body.error === 'object'
        ? (body.error as { message?: unknown; code?: unknown; details?: unknown })
        : null;

    const structuredMessage =
      errorObj && typeof errorObj.message === 'string' ? errorObj.message : null;
    const structuredCode =
      errorObj && typeof errorObj.code === 'string' ? errorObj.code : undefined;
    const structuredDetails = errorObj ? errorObj.details : undefined;

    const detailField =
      body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string'
        ? body.detail
        : null;
    const statusLabel = response.statusText
      ? `${response.status} ${response.statusText}`
      : `HTTP ${response.status}`;

    const message = structuredMessage || detailField || `API request failed (${statusLabel})`;
    const rawDetail = structuredDetails
      ? `${statusLabel} (${url}): ${JSON.stringify(structuredDetails)}`
      : `${statusLabel} (${url})`;

    throw new ApiError(message, response.status, structuredCode, {
      kind: 'http_error',
      endpoint: url,
      details: structuredDetails,
      rawDetail,
      elapsedMs,
    });
  }

  if (!isJsonContentType || body === null) {
    throw new ApiError(
      'Endpoint did not return MoonSafe JSON. This host may be serving a static page instead of FastAPI.',
      502,
      'invalid_json_response',
      {
        kind: 'invalid_response',
        endpoint: url,
        rawDetail: `Received content-type "${contentType || 'unknown'}" from ${url} (HTTP ${response.status}).`,
        elapsedMs,
      },
    );
  }

  return body as T;
}

export async function checkApiHealth(options?: {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ApiConnectionDiagnostics> {
  const checkedAt = new Date().toISOString();
  const effectiveBase =
    options?.baseUrl !== undefined ? normalizeBaseUrl(options.baseUrl) : getApiBaseUrl();
  const baseLabel = effectiveBase || 'Same-origin (/api)';
  const endpoint = buildApiEndpoint('/health', effectiveBase);
  const validation = validateApiBaseUrl(effectiveBase);

  if (!validation.valid) {
    return {
      status: 'unavailable',
      ok: false,
      baseUrl: baseLabel,
      endpoint,
      checkedAt,
      latencyMs: null,
      httpStatus: null,
      screeningOnly: null,
      summary: validation.error ?? 'Backend API URL is invalid.',
      guidance: 'Update the FastAPI URL or clear it to use same-origin /api routes.',
      errorKind: 'invalid_url',
      technicalDetail: `Invalid URL value: "${effectiveBase}"`,
    };
  }

  if (validation.mixedContentWarning) {
    return {
      status: 'unavailable',
      ok: false,
      baseUrl: baseLabel,
      endpoint,
      checkedAt,
      latencyMs: null,
      httpStatus: null,
      screeningOnly: null,
      summary: 'Browser blocks plain HTTP API URLs from an HTTPS page.',
      guidance: 'Use an https:// URL for your deployed FastAPI backend.',
      errorKind: 'mixed_content',
      technicalDetail: `Page origin ${window.location.origin} cannot fetch insecure endpoint ${endpoint}.`,
    };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const payload = await requestJson<ApiHealthResponse>(
      '/health',
      { method: 'GET', signal: options?.signal },
      { timeoutMs, baseUrlOverride: effectiveBase },
    );
    const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const latencyMs = Math.max(1, Math.round(finishedAt - startedAt));

    if (!payload || payload.status !== 'ok') {
      return {
        status: 'unavailable',
        ok: false,
        baseUrl: baseLabel,
        endpoint,
        checkedAt,
        latencyMs,
        httpStatus: 200,
        screeningOnly: typeof payload?.screening_only === 'boolean' ? payload.screening_only : null,
        summary: 'Endpoint responded, but its /health payload did not match MoonSafe FastAPI.',
        guidance: 'Verify the URL points to the MoonSafe FastAPI service.',
        errorKind: 'invalid_response',
        technicalDetail: `GET ${endpoint} returned: ${JSON.stringify(payload)}`,
      };
    }

    return {
      status: 'reachable',
      ok: true,
      baseUrl: baseLabel,
      endpoint,
      checkedAt,
      latencyMs,
      httpStatus: 200,
      screeningOnly: typeof payload.screening_only === 'boolean' ? payload.screening_only : true,
      summary: `FastAPI backend is reachable (${latencyMs} ms).`,
      guidance: validation.pathWarning,
      technicalDetail: `GET ${endpoint} -> 200 OK ${JSON.stringify(payload)}`,
    };
  } catch (err) {
    const formatted = formatBackendError(err);
    const apiErr = err instanceof ApiError ? err : null;

    if (apiErr?.kind === 'timeout') {
      return {
        status: 'unavailable',
        ok: false,
        baseUrl: baseLabel,
        endpoint,
        checkedAt,
        latencyMs: apiErr.elapsedMs ?? null,
        httpStatus: null,
        screeningOnly: null,
        timedOut: true,
        errorKind: 'timeout',
        summary: `The backend API has not responded yet (${formatSecondsLabel(timeoutMs)} elapsed).`,
        guidance: 'The server may be offline, overloaded, or slow to reply. Retry the check or verify the service URL.',
        technicalDetail: formatted.technicalDetail ?? `Timed out waiting for GET ${endpoint}`,
      };
    }

    if (apiErr?.kind === 'invalid_response' || apiErr?.status === 404) {
      return {
        status: 'unavailable',
        ok: false,
        baseUrl: baseLabel,
        endpoint,
        checkedAt,
        latencyMs: apiErr.elapsedMs ?? null,
        httpStatus: apiErr.status || null,
        screeningOnly: null,
        errorKind: apiErr.kind,
        summary:
          !effectiveBase
            ? 'No FastAPI backend is responding on this website host.'
            : 'The configured URL did not serve the MoonSafe /health API.',
        guidance:
          'Enter the origin URL of your deployed FastAPI backend (HTTPS) or set VITE_API_BASE_URL.',
        technicalDetail: formatted.technicalDetail ?? `${apiErr.message} (${endpoint})`,
      };
    }

    return {
      status: 'unavailable',
      ok: false,
      baseUrl: baseLabel,
      endpoint,
      checkedAt,
      latencyMs: apiErr?.elapsedMs ?? null,
      httpStatus: apiErr?.status || null,
      screeningOnly: null,
      errorKind: apiErr?.kind ?? 'unknown',
      summary: formatted.summary,
      guidance:
        apiErr?.kind === 'network_or_cors'
          ? `Check that the FastAPI server is running over HTTPS and includes this origin in MOONSAFE_CORS_ORIGINS.`
          : 'Check the backend URL and try again.',
      technicalDetail: formatted.technicalDetail ?? `GET ${endpoint} failed.`,
    };
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof ApiError && err.kind === 'aborted') ||
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function formatBackendError(err: unknown): FormattedBackendError {
  if (err instanceof ApiError) {
    const detailParts = [
      err.code ? `code=${err.code}` : null,
      err.status ? `http=${err.status}` : null,
      err.endpoint ? `endpoint=${err.endpoint}` : null,
      err.elapsedMs !== undefined ? `elapsed=${err.elapsedMs}ms` : null,
      err.rawDetail ? err.rawDetail : null,
    ].filter(Boolean);

    return {
      summary: err.message,
      code: err.code,
      status: err.status || undefined,
      kind: err.kind,
      timedOut: err.timedOut,
      technicalDetail: detailParts.length > 0 ? detailParts.join(' · ') : null,
    };
  }

  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const nested =
      obj.error && typeof obj.error === 'object'
        ? (obj.error as BackendJobErrorPayload)
        : (obj as BackendJobErrorPayload);
    const message =
      typeof nested.message === 'string' && nested.message.trim()
        ? nested.message
        : err instanceof Error
          ? err.message
          : 'Unexpected API error.';
    const code = typeof nested.code === 'string' ? nested.code : undefined;
    const detailsText = nested.details ? JSON.stringify(nested.details) : null;
    const technicalParts = [code ? `code=${code}` : null, detailsText].filter(Boolean);

    return {
      summary: message,
      code,
      timedOut: false,
      technicalDetail: technicalParts.length > 0 ? technicalParts.join(' · ') : null,
    };
  }

  if (typeof err === 'string' && err.trim()) {
    return {
      summary: err,
      timedOut: false,
      technicalDetail: null,
    };
  }

  return {
    summary: 'Unexpected API error.',
    timedOut: false,
    technicalDetail: null,
  };
}

export function getImagePreviewUrl(imageId: string): string {
  return buildApiEndpoint(`/api/images/${encodeURIComponent(imageId)}/preview`);
}

export async function listImages(signal?: AbortSignal): Promise<ImageMetadata[]> {
  const payload = await requestJson<ImageListResponse | ImageMetadata[]>('/api/images', {
    method: 'GET',
    signal,
  });
  if (Array.isArray(payload)) {
    return payload;
  }
  return Array.isArray(payload?.images) ? payload.images : [];
}

export async function uploadImage(
  payload: UploadImagePayload,
  signal?: AbortSignal,
): Promise<ImageUploadResponse> {
  if (signal?.aborted) {
    throw new ApiError('Request was cancelled before it was sent.', 0, 'aborted', {
      kind: 'aborted',
    });
  }
  const prepared = await prepareUploadPayload(payload);
  if (signal?.aborted) {
    throw new ApiError('Request was cancelled.', 0, 'aborted', {
      kind: 'aborted',
    });
  }
  const form = new FormData();
  form.append('file', prepared.file);
  if (prepared.manifest) {
    form.append('manifest', prepared.manifest);
  }

  const inlineMeta: Record<string, unknown> = {};
  if (prepared.sourceImageId?.trim()) {
    inlineMeta.source_image_id = prepared.sourceImageId.trim();
  }
  if (prepared.gsdXMPerPx?.trim()) {
    const gx = Number(prepared.gsdXMPerPx.trim());
    inlineMeta.gsd_x_m_per_px = gx;
    form.append('gsd', String(gx));
  }
  if (prepared.gsdYMPerPx?.trim()) {
    inlineMeta.gsd_y_m_per_px = Number(prepared.gsdYMPerPx.trim());
  }
  if (prepared.coverage) {
    inlineMeta.coverage = prepared.coverage;
    form.append('coverage', prepared.coverage.toUpperCase());
  }
  if (Object.keys(inlineMeta).length > 0) {
    form.append('metadata_json', JSON.stringify(inlineMeta));
  }

  const raw = await requestJson<ImageUploadResponse | ImageMetadata>(
    '/api/images',
    {
      method: 'POST',
      body: form,
      signal,
    },
    { timeoutMs: DEFAULT_UPLOAD_TIMEOUT_MS },
  );

  if ('metadata' in raw && raw.metadata) {
    return raw;
  }

  const meta = raw as ImageMetadata;
  return {
    image_id: meta.image_id,
    metadata: meta,
    preview_url: getImagePreviewUrl(meta.image_id),
  };
}

export async function startProcessingJob(
  payload: JobCreateRequest,
  signal?: AbortSignal,
): Promise<JobCreateResponse> {
  return requestJson<JobCreateResponse>('/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export async function getJobStatus(
  jobId: string,
  signal?: AbortSignal,
): Promise<JobStatusResponse> {
  return requestJson<JobStatusResponse>(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    signal,
  });
}

export async function getJobResults(
  jobId: string,
  signal?: AbortSignal,
): Promise<JobResultsResponse> {
  return requestJson<JobResultsResponse>(`/api/jobs/${encodeURIComponent(jobId)}/results`, {
    method: 'GET',
    signal,
  });
}
