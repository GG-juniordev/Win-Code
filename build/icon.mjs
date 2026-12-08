// Renders the app icon from the same artwork as the in-app logo.
import { chromium } from 'playwright';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#4FB4FF"/><stop offset="1" stop-color="#0A5BE0"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g)"/><path d="M23 22 12 32l11 10M41 22l11 10-11 10" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><g transform="rotate(38 32 32)"><rect x="28.5" y="24" width="7" height="28" rx="2.5" fill="#FFD27A"/><rect x="20" y="14" width="24" height="12" rx="3" fill="#fff"/></g></svg>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.setContent(`<style>body{margin:0}</style>${svg}`);
await p.screenshot({ path: 'build/icon.png', omitBackground: true });
await b.close();
