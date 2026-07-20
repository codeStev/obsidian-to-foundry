// Derive a stable 16-char Foundry document id from a vaultId. Feeding this as
// `_id` with the relay's keepId+override create turns each push into an
// idempotent upsert (same note → same actor id → replaced in place, never
// duplicated), which also keeps embedded items in sync.
//
// Pure JS (cyrb128 + sfc32) so this stays environment-agnostic: identical
// output in Node (CLI) and the Obsidian/Electron renderer, no node:crypto.

// Foundry ids are 16 chars from this 62-char alphabet (foundry.utils.randomID).
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function stableFoundryId(seed: string): string {
	const [a, b, c, d] = cyrb128(seed);
	const next = sfc32(a, b, c, d);
	let id = '';
	for (let i = 0; i < 16; i++) id += ALPHABET[Math.floor(next() * ALPHABET.length)];
	return id;
}

// 128-bit hash of a string (public-domain cyrb128).
function cyrb128(str: string): [number, number, number, number] {
	let h1 = 1779033703;
	let h2 = 3144134277;
	let h3 = 1013904242;
	let h4 = 2773480762;
	for (let i = 0; i < str.length; i++) {
		const k = str.charCodeAt(i);
		h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
		h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
		h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
		h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
	}
	h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
	h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
	h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
	h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
	h1 ^= h2 ^ h3 ^ h4;
	return [h1 >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

// Seeded PRNG (public-domain sfc32) → deterministic stream in [0, 1).
function sfc32(a: number, b: number, c: number, d: number): () => number {
	return function () {
		a >>>= 0;
		b >>>= 0;
		c >>>= 0;
		d >>>= 0;
		let t = (a + b) | 0;
		a = b ^ (b >>> 9);
		b = (c + (c << 3)) | 0;
		c = (c << 21) | (c >>> 11);
		d = (d + 1) | 0;
		t = (t + d) | 0;
		c = (c + t) | 0;
		return (t >>> 0) / 4294967296;
	};
}
