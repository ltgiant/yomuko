/** 서버가 시작할 때 한 번 불린다. Node.js 런타임에서만 설정을 읽는다 (instrumentation-node.ts) */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { registerNode } = await import('./instrumentation-node');
  await registerNode();
}
