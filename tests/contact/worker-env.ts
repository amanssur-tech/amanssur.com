// Mutable binding stub for the contact route tests.
// `DurableObject` exists only so tests can instantiate the real state class
// against an in-memory storage shim bundled with esbuild.
export const env: Record<string, unknown> = {};

export class DurableObject {
  ctx: unknown;
  env: unknown;

  constructor(ctx: unknown, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }
}
