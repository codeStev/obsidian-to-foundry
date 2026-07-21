// Transport unit tests: verify the request the RelayClient builds against the
// ThreeHats relay /create endpoint (mocked fetch — no live relay needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapNote } from '../src/core/index.ts';
import type { Frontmatter } from '../src/core/index.ts';
import { RelayClient, stableFoundryId } from '../src/transport/index.ts';

const doc = () => mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'npc', name: 'Goblin' } as Frontmatter, body: '', vaultId: 'npc/goblin' }).doc!;

test('stableFoundryId is deterministic and a valid 16-char Foundry id', () => {
	const a = stableFoundryId('npc/goblin');
	assert.equal(a, stableFoundryId('npc/goblin'));
	assert.notEqual(a, stableFoundryId('npc/orc'));
	assert.match(a, /^[A-Za-z0-9]{16}$/);
});

test('push --pack routes through /execute-js with an idempotent upsert script', async () => {
	let captured: { url: string; init: RequestInit } | undefined;
	const fakeFetch = async (url: string, init?: RequestInit) => {
		captured = { url, init: init! };
		return new Response(JSON.stringify({ success: true, result: { uuid: 'Item.x' } }), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3010', apiKey: 'KEY', clientId: 'w1' }, fakeFetch);
	const item = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'weapon', name: 'Iron Sword' } as Frontmatter, vaultId: 'items/iron-sword' }).doc!;

	const r = await client.push(item, { pack: 'world.my-bestiary' });
	assert.ok(r.ok);
	assert.equal(captured!.url, 'http://host:3010/execute-js?clientId=w1');
	const script = JSON.parse(String(captured!.init.body)).script as string;
	assert.match(script, /const entityType = "Item"/);
	assert.match(script, /getDocumentClass\(entityType\)/);
	assert.match(script, /const packId = "world\.my-bestiary"/);
	assert.match(script, /deleteDocuments/); // delete-first for idempotency
	assert.match(script, /keepId: true/);
	assert.match(script, new RegExp(stableFoundryId('items/iron-sword'))); // deterministic id embedded
});

test('push --pack surfaces a disabled/error result from execute-js', async () => {
	const fakeFetch = async () => new Response(JSON.stringify({ success: false, error: 'execute-js is disabled' }), { status: 200 });
	const client = new RelayClient({ baseUrl: 'http://host:3010', apiKey: 'K', clientId: 'w' }, fakeFetch);
	const item = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'weapon', name: 'X' } as Frontmatter, vaultId: 'i/x' }).doc!;
	const r = await client.push(item, { pack: 'world.p' });
	assert.equal(r.ok, false);
	assert.match(r.error!, /disabled/);
});

test('push posts an idempotent upsert to /create', async () => {
	let captured: { url: string; init: RequestInit } | undefined;
	const fakeFetch = async (url: string, init?: RequestInit) => {
		captured = { url, init: init! };
		return new Response(JSON.stringify({ uuid: 'Actor.x' }), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3011/', apiKey: 'KEY', clientId: 'world-1' }, fakeFetch);

	const r = await client.push(doc());
	assert.ok(r.ok);
	assert.equal(r.vaultId, 'npc/goblin');
	assert.equal(r.foundryId, stableFoundryId('npc/goblin'));

	// URL: trailing slash collapsed, clientId in query
	assert.equal(captured!.url, 'http://host:3011/create?clientId=world-1');
	const headers = captured!.init.headers as Record<string, string>;
	assert.equal(headers['x-api-key'], 'KEY');

	const payload = JSON.parse(String(captured!.init.body));
	assert.equal(payload.entityType, 'Actor');
	assert.equal(payload.keepId, true);
	assert.equal(payload.override, true);
	assert.equal(payload.data._id, stableFoundryId('npc/goblin')); // deterministic upsert key
	assert.equal(payload.data.name, 'Goblin');
	assert.equal(payload.data.type, 'npc');
	assert.equal(payload.entityType, 'Actor');
});

test('push sends entityType Item for item documents', async () => {
	let payload: any;
	const fakeFetch = async (_url: string, init?: RequestInit) => {
		payload = JSON.parse(String(init!.body));
		return new Response('{}', { status: 200 });
	};
	const item = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': 'basic', name: 'Rusty Dagger', accuracy: 7 } as Frontmatter, body: '', vaultId: 'items/rusty-dagger' }).doc!;
	await new RelayClient({ baseUrl: 'http://h:3011', apiKey: 'K', clientId: 'w' }, fakeFetch).push(item);
	assert.equal(payload.entityType, 'Item');
	assert.equal(payload.data.type, 'basic');
});

test('push reports relay errors without throwing', async () => {
	const fakeFetch = async () => new Response(JSON.stringify({ error: 'no world connected' }), { status: 400 });
	const client = new RelayClient({ baseUrl: 'http://host:3011', apiKey: 'K', clientId: 'w' }, fakeFetch);
	const r = await client.push(doc());
	assert.equal(r.ok, false);
	assert.equal(r.status, 400);
	assert.match(r.error!, /no world connected/);
});

test('push reports network failure', async () => {
	const fakeFetch = async () => {
		throw new Error('ECONNREFUSED');
	};
	const client = new RelayClient({ baseUrl: 'http://host:3011', apiKey: 'K', clientId: 'w' }, fakeFetch);
	const r = await client.push(doc());
	assert.equal(r.ok, false);
	assert.match(r.error!, /ECONNREFUSED/);
});
