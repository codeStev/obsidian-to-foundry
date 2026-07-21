// Reverse (Pull) tests: rendering a Foundry actor source doc into note content,
// the managed-region splice (which must preserve user prose), the pull-only
// guardrail, and the RelayClient read methods (mocked fetch). Run: `node --test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapNote, renderNote, spliceManagedBlock } from '../src/core/index.ts';
import { RelayClient } from '../src/transport/index.ts';

// A minimal projectfu character source doc as /get would return it (.data).
const character = () => ({
	name: 'Aline',
	type: 'character',
	_id: 'HzVI7cB4Fk7pnI5h',
	items: [{ name: 'Guardian', type: 'class' }],
	system: {
		level: { value: 5 },
		attributes: { dex: { base: 8 }, ins: { base: 8 }, mig: { base: 10 }, wlp: { base: 8 } },
		resources: {
			hp: { value: 30, bonus: 0 },
			mp: { value: 20, bonus: 0 },
			ip: { value: 6, bonus: 0 },
			zenit: { value: 100 },
			fp: { value: 3 },
			exp: { value: 10 },
			identity: { name: 'The Wanderer' },
			pronouns: { name: 'she/her' },
			theme: { name: 'Hope' },
			origin: { name: 'Coastal village' },
		},
		affinities: { fire: { base: 2 }, ice: { base: -1 } },
		description: '<p>A weary traveller.</p>',
	},
});

test('renders a character into managed frontmatter + readable body', () => {
	const r = renderNote({ systemId: 'projectfu', doc: character() });
	assert.ok(r.ok);
	assert.equal(r.subType, 'character');
	assert.equal(r.name, 'Aline');
	assert.deepEqual(
		{ 'fu-type': r.frontmatter!['fu-type'], name: r.frontmatter!['name'], uuid: r.frontmatter!['foundry-uuid'] },
		{ 'fu-type': 'character', name: 'Aline', uuid: 'Actor.HzVI7cB4Fk7pnI5h' },
	);
	assert.ok(typeof r.frontmatter!['foundry-synced'] === 'string');
	const body = r.body!;
	assert.match(body, /level 5 character/);
	assert.match(body, /MIG d10/);
	// HP max is recomputed from the model formula: mig 10*5 + level 5 = 55.
	assert.match(body, /\*\*HP\*\* 30\/55/);
	assert.match(body, /she\/her/);
	assert.match(body, /fire _\(immune\)_/);
	assert.match(body, /ice _\(vulnerable\)_/);
	assert.match(body, /Guardian.*\(class\)/);
	assert.match(body, /A weary traveller\./); // HTML description -> markdown
});

test('renders party members as [[links]] via resolveUuid', () => {
	const doc = { name: 'The Band', type: 'party', _id: 'p1', system: { characters: ['Actor.HzVI7cB4Fk7pnI5h'] } };
	const r = renderNote({ systemId: 'projectfu', doc, resolveUuid: (u) => (u === 'Actor.HzVI7cB4Fk7pnI5h' ? 'Aline' : undefined) });
	assert.ok(r.ok);
	assert.match(r.body!, /\[\[Aline\]\]/);
});

test('renders stash and npc subtypes', () => {
	const stash = renderNote({ systemId: 'projectfu', doc: { name: 'Shop', type: 'stash', _id: 's1', system: { merchant: true, rates: { recharge: 10, item: 1 }, resources: { zenit: { value: 50 } } } } });
	assert.ok(stash.ok);
	assert.match(stash.body!, /Merchant/);
	assert.match(stash.body!, /\*\*Zenit\*\* 50/);

	const npc = renderNote({ systemId: 'projectfu', doc: { name: 'Goblin', type: 'npc', _id: 'n1', system: { level: { value: 5 }, species: { value: 'humanoid' }, rank: { value: 'soldier' } } } });
	assert.ok(npc.ok);
	assert.match(npc.body!, /Species\*\* humanoid/);
});

test('rejects an unknown actor subtype', () => {
	const r = renderNote({ systemId: 'projectfu', doc: { name: 'X', type: 'vehicle', _id: 'v1', system: {} } });
	assert.equal(r.ok, false);
	assert.match(r.errors.join(' '), /vehicle/);
});

test('spliceManagedBlock preserves user prose around the block', () => {
	const first = spliceManagedBlock('# My PC\n\nBackstory with [[session-1]].\n', 'STATE-ONE');
	assert.match(first, /Backstory with \[\[session-1\]\]/);
	assert.match(first, /STATE-ONE/);

	// Re-splice replaces only the managed region; prose stays put.
	const second = spliceManagedBlock(first, 'STATE-TWO');
	assert.match(second, /Backstory with \[\[session-1\]\]/);
	assert.match(second, /STATE-TWO/);
	assert.doesNotMatch(second, /STATE-ONE/);
	assert.equal(second.match(/otf:foundry-state/g)?.length, 1); // exactly one block
});

test('pushing a pull-only actor type is refused (character/party/stash)', () => {
	for (const t of ['character', 'party', 'stash']) {
		const r = mapNote({ systemId: 'projectfu', frontmatter: { 'fu-type': t, name: 'X' }, vaultId: `x/${t}` });
		assert.equal(r.ok, false, `${t} must not push`);
		assert.equal(r.skipped, undefined, `${t} is an explicit refusal, not a skip`);
		assert.match(r.errors.join(' '), /pull-only/);
	}
});

test('RelayClient.search parses hits and builds the right URL', async () => {
	let url = '';
	const fetchImpl = async (u: string) => {
		url = u;
		return new Response(JSON.stringify({ results: [{ name: 'Aline', uuid: 'Actor.a', subType: 'character', documentType: 'Actor', folder: null, icon: 'x.svg' }] }), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3010/', apiKey: 'K', clientId: 'w1' }, fetchImpl);
	const res = await client.search('documentType:Actor');
	assert.ok(res.ok);
	assert.equal(url, 'http://host:3010/search?clientId=w1&filter=documentType%3AActor');
	assert.deepEqual(res.hits[0], { name: 'Aline', uuid: 'Actor.a', subType: 'character', documentType: 'Actor', folder: null, icon: 'x.svg' });
});

test('RelayClient.get unwraps the .data envelope', async () => {
	let url = '';
	const fetchImpl = async (u: string) => {
		url = u;
		return new Response(JSON.stringify({ type: 'get-result', uuid: 'Actor.a', data: { name: 'Aline', type: 'character' } }), { status: 200 });
	};
	const client = new RelayClient({ baseUrl: 'http://host:3010', apiKey: 'K', clientId: 'w1' }, fetchImpl);
	const res = await client.get('Actor.a');
	assert.ok(res.ok);
	assert.equal(url, 'http://host:3010/get?clientId=w1&uuid=Actor.a');
	assert.equal(res.data!['name'], 'Aline');
});
