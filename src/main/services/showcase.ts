// The showcase app lives in examples/, where it is also the preview engine's stress test.
export const SHOWCASE = import.meta.glob('../../../examples/PulseGlassDemo/PulseGlassDemo/**/*.{swift,json}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
