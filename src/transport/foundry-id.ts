// Derive a stable 16-char Foundry document id from a vaultId. Feeding this as
// `_id` with the relay's keepId+override create turns each push into an
// idempotent upsert (same note → same actor id → replaced in place, never
// duplicated), which also keeps embedded items in sync.
//
// Node-only (node:crypto). The Obsidian plugin will use Web Crypto instead;
// this lives outside core/ so the browser bundle never imports node:crypto.
import { createHash } from 'node:crypto';

// Foundry ids are 16 chars from this 62-char alphabet (foundry.utils.randomID).
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function stableFoundryId(seed: string): string {
	const hash = createHash('sha256').update(seed).digest();
	let id = '';
	for (let i = 0; i < 16; i++) id += ALPHABET[hash[i]! % ALPHABET.length];
	return id;
}
