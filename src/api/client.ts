import { ensureFreshSession, SESSION_MODE_HEADERS, withSessionLock } from './sessionRefresh'
import type { ApiError } from './types'
import { NetworkError } from '../lib/errors'
import {
  announceSessionChange,
  clearStoredAuth,
  expireStoredAuth,
  getMemorySession,
  getSessionEpoch,
  hasSessionHint,
  queueSessionAdoption,
  readAuthTokenState,
  setMemorySession,
  setSignOutPending,
  type AuthTokenState,
} from './authSession'

/**
 * Dev: same-origin → Vite proxy.
 * Production (Render Web Service): same-origin → scripts/serve-prod.mjs proxy → Render API.
 * Chỉ set VITE_API_BASE_URL khi gọi API trực tiếp (cần CORS trên backend).
 * Phiên đăng nhập dùng cookie của origin frontend nên luôn cần proxy cùng origin.
 */
function resolveApiBase(): string {
  if (import.meta.env.DEV) return ''
  const fromEnv = import.meta.env.VITE_API_BASE_URL
  if (fromEnv != null && String(fromEnv).trim() !== '') return String(fromEnv).replace(/\/$/, '')
  return ''
}

const API_BASE = resolveApiBase()
const API_TIMEOUT_MS = 20_000
export const AI_REQUEST_TIMEOUT_MS = 40_000
const UPLOAD_TIMEOUT_MS = 90_000

export class ApiRequestError extends Error {
  status: number
  body: ApiError

  constructor(status: number, body: ApiError) {
    super(body.detail ?? body.title ?? `Request failed (${status})`)
    this.status = status
    this.body = body
  }
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const external = init.signal
  const onExternalAbort = () => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', onExternalAbort, { once: true })
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (error) {
    if (external?.aborted) {
      throw error instanceof DOMException ? error : new DOMException('Aborted', 'AbortError')
    }
    if (timedOut || controller.signal.aborted) {
      throw new ApiRequestError(408, {
        detail: 'Máy chủ phản hồi quá chậm. Vui lòng thử lại.',
      })
    }
    throw error
  } finally {
    window.clearTimeout(timeoutId)
    external?.removeEventListener('abort', onExternalAbort)
  }
}

function getTokenState(): AuthTokenState {
  return readAuthTokenState()
}

export function getStoredSession(): { accessToken: string; userId: string | null; email: string | null } | null {
  const { token: accessToken } = getTokenState()
  if (!accessToken) return null
  const session = getMemorySession()
  return {
    accessToken,
    userId: session?.userId ?? null,
    email: session?.email ?? null,
  }
}

/** Whether requests should authenticate, including while a cookie session is still being restored. */
export function mayHaveSession(): boolean {
  return Boolean(getStoredSession()?.accessToken) || hasSessionHint()
}

export function persistSession(accessToken: string, userId?: string | null, email?: string | null, refreshToken?: string | null) {
  clearStoredAuth()
  setSignOutPending(false)
  setMemorySession({ accessToken, userId: userId ?? null, email: email ?? null })
  // Only sign-in links still hand tokens to the page; the next session check moves them into cookies.
  if (refreshToken) queueSessionAdoption(accessToken, refreshToken)
  else announceSessionChange({ type: 'signed-in', userId: getMemorySession()?.userId })
}

export function getApiBaseUrl(): string {
  return resolveApiBase()
}

export function clearSession() {
  clearStoredAuth()
}

type RequestOptions = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  auth?: boolean
  params?: Record<string, string | number | boolean | string[] | undefined>
  signal?: AbortSignal
  timeoutMs?: number
  sessionRetried?: boolean
  /** The response starts a session: ask for cookies instead of a refresh token in the body. */
  issuesSession?: boolean
}

function buildUrl(path: string, params?: RequestOptions['params']): string {
  const urlString = path.startsWith('http') ? path : `${API_BASE}${path}`
  const url = urlString.startsWith('http')
    ? new URL(urlString)
    : new URL(urlString, typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173')
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, item)
      } else {
        url.searchParams.set(key, String(value))
      }
    }
  }
  return url.toString()
}

function parseErrorBody(text: string, statusText: string): ApiError {
  if (!text) return { detail: statusText || 'Unknown error' }
  try {
    return (JSON.parse(text) as ApiError) ?? { detail: statusText }
  } catch {
    return { detail: statusText || 'Unknown error' }
  }
}

function sessionStillCurrent(epoch: number) {
  return getSessionEpoch() === epoch
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, params, signal, timeoutMs = API_TIMEOUT_MS, issuesSession = false } = options
  if (auth) await ensureFreshSession()
  const tokenState = auth ? getTokenState() : { token: null, expired: false }
  const sessionEpoch = getSessionEpoch()
  if (auth && !tokenState.token) {
    throw new ApiRequestError(401, {
      detail: tokenState.expired
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : 'Bạn cần đăng nhập để sử dụng chức năng này.',
    })
  }

  const headers: Record<string, string> = {
    ...options.headers,
    Accept: 'application/json',
    ...(issuesSession ? SESSION_MODE_HEADERS : {}),
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  if (tokenState.token) headers.Authorization = `Bearer ${tokenState.token}`

  let response: Response
  try {
    const send = () => fetchWithTimeout(buildUrl(path, params), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    }, timeoutMs)
    response = await (issuesSession ? withSessionLock(send) : send())
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw error
    }
    // Wi‑Fi vẫn bật nhưng API/proxy chết ≠ mất mạng của user
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new NetworkError()
    }
    throw new ApiRequestError(0, {
      detail: 'Không kết nối được máy chủ. Vui lòng thử lại sau.',
    })
  }

  if (response.status === 204) {
    if (auth && !sessionStillCurrent(sessionEpoch)) throw new DOMException('Session changed', 'AbortError')
    return undefined as T
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text) as unknown
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    if (auth && tokenState.token && response.status === 401 && getTokenState().token === tokenState.token) {
      const renewed = options.sessionRetried ? null : await ensureFreshSession(tokenState.token)
      if (renewed && renewed !== tokenState.token) return apiRequest<T>(path, { ...options, sessionRetried: true })
      expireStoredAuth()
    }
    throw new ApiRequestError(
      response.status,
      (data as ApiError) ?? parseErrorBody(text, response.statusText),
    )
  }

  if (auth && !sessionStillCurrent(sessionEpoch)) throw new DOMException('Session changed', 'AbortError')
  return data as T
}

const UPLOAD_BUSY_RETRIES = 2

/** Multipart upload (do not set Content-Type — browser sets boundary). */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  options?: { auth?: boolean; params?: RequestOptions['params']; sessionRetried?: boolean; busyRetries?: number },
): Promise<T> {
  const auth = options?.auth !== false
  if (auth) await ensureFreshSession()
  const tokenState = auth ? getTokenState() : { token: null, expired: false }
  const sessionEpoch = getSessionEpoch()
  if (auth && !tokenState.token) {
    throw new ApiRequestError(401, {
      detail: tokenState.expired
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : 'Bạn cần đăng nhập để sử dụng chức năng này.',
    })
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (tokenState.token) headers.Authorization = `Bearer ${tokenState.token}`

  let response: Response
  try {
    response = await fetchWithTimeout(buildUrl(path, options?.params), {
      method: 'POST',
      headers,
      body: formData,
    }, UPLOAD_TIMEOUT_MS)
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new NetworkError()
    }
    throw new ApiRequestError(0, {
      detail: 'Không kết nối được máy chủ. Vui lòng thử lại sau.',
    })
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text) as unknown
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    // The server queues one upload at a time; a busy answer just means "wait a moment", so retry it for the user.
    const busyRetries = options?.busyRetries ?? 0
    if (response.status === 429 && busyRetries < UPLOAD_BUSY_RETRIES) {
      const retryAfter = Number(response.headers.get('Retry-After'))
      const waitMs = Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 3000, 10_000)
      await new Promise(resolve => setTimeout(resolve, waitMs))
      if (!auth || sessionStillCurrent(sessionEpoch)) return apiUpload<T>(path, formData, { ...options, busyRetries: busyRetries + 1 })
    }
    if (auth && tokenState.token && response.status === 401 && getTokenState().token === tokenState.token) {
      const renewed = options?.sessionRetried ? null : await ensureFreshSession(tokenState.token)
      if (renewed && renewed !== tokenState.token) return apiUpload<T>(path, formData, { ...options, sessionRetried: true })
      expireStoredAuth()
    }
    throw new ApiRequestError(
      response.status,
      (data as ApiError) ?? parseErrorBody(text, response.statusText),
    )
  }

  if (auth && !sessionStillCurrent(sessionEpoch)) throw new DOMException('Session changed', 'AbortError')
  return data as T
}

/** Authenticated binary download, used for private chat attachments. */
export async function apiDownload(path: string, sessionRetried = false): Promise<Blob> {
  await ensureFreshSession()
  const tokenState = getTokenState()
  const sessionEpoch = getSessionEpoch()
  if (!tokenState.token) {
    throw new ApiRequestError(401, {
      detail: tokenState.expired
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : 'Bạn cần đăng nhập để xem nội dung này.',
    })
  }

  let response: Response
  try {
    response = await fetchWithTimeout(buildUrl(path), {
      headers: { Authorization: `Bearer ${tokenState.token}` },
    }, API_TIMEOUT_MS)
  } catch (error) {
    if (error instanceof ApiRequestError) throw error
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new NetworkError()
    }
    throw new ApiRequestError(0, { detail: 'Không kết nối được máy chủ.' })
  }

  if (!response.ok) {
    if (response.status === 401 && getTokenState().token === tokenState.token) {
      const renewed = sessionRetried ? null : await ensureFreshSession(tokenState.token ?? undefined)
      if (renewed && renewed !== tokenState.token && !sessionRetried) return apiDownload(path, true)
      expireStoredAuth()
    }
    const text = await response.text()
    throw new ApiRequestError(response.status, parseErrorBody(text, response.statusText))
  }

  const blob = await response.blob()
  if (!sessionStillCurrent(sessionEpoch)) throw new DOMException('Session changed', 'AbortError')
  return blob
}

