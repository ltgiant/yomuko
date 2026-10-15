import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const loadEnvConfig = vi.fn();
vi.mock('@next/env', () => ({ loadEnvConfig }));

afterEach(() => {
  vi.unstubAllEnvs();
  loadEnvConfig.mockClear();
});

describe('register', () => {
  it('loads the monorepo root .env in the Node.js server runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('NODE_ENV', 'development');
    const { register } = await import('./instrumentation');

    await register();

    expect(loadEnvConfig).toHaveBeenCalledWith(path.resolve(process.cwd(), '../..'), true);
  });

  it('uses only platform variables in production but checks them once', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SERVICE_TOKEN', 'short');
    vi.stubEnv('TRUST_PROXY', '');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = await import('./instrumentation');

    await register();

    expect(loadEnvConfig).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce(); // 서비스 토큰·워커 주소 설정 오류
    expect(warn).toHaveBeenCalledOnce(); // TRUST_PROXY 미설정: 모든 요청이 한 한도를 나눈다
    error.mockRestore();
    warn.mockRestore();
  });

  it('does nothing in the edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const { register } = await import('./instrumentation');

    await register();

    expect(loadEnvConfig).not.toHaveBeenCalled();
  });
});
