import type { ApiError } from './generated/contracts';

export type ApiMeta = Record<string, unknown>;


export interface ApiSuccess<T> {
  success: true;
  data: T;
  error: null;
  meta: ApiMeta;
}

export interface ApiFailure {
  success: false;
  data: null;
  error: ApiError;
  meta: ApiMeta;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;

export function ok<T>(data: T, meta: ApiMeta = {}): ApiSuccess<T> {
  return { success: true, data, error: null, meta: { ...meta } };
}

export function fail(code: string, message: string, meta: ApiMeta = {}): ApiFailure {
  return { success: false, data: null, error: { code, message }, meta: { ...meta } };
}
