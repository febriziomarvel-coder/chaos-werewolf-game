import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PRESETS, ROLES, type ChatMessage } from '@wsc/shared';
import { buildPlayerView, createGame, secureRng, type GameState } from '@wsc/engine';
import { HeuristicBrain } from '../src/ai/brain';
import { MOOD } from '../src/ai/conversation';
import { configFromEnv, OpenAiCompatible, type LlmProvider, type LlmRequest } from '../src/ai/provider';
import { buildPrompt, parseUtterance, Talker, type TalkInput } from '../src/ai/talker';
import { Room, type Connection } from '../src/room';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const game = (n = 16): GameState => createGame({
  id: 'x', now: Date.now(), rng: secureRng, composition: PRESETS[n]!,
  settings: { discussionMs: 60_000, peacefulFirstNight: true, revealRoleOnDeath: true, replaceKickedWithAi: true },
  seats: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Nama${String.fromCharCode(65 + i)}`, isAI: true })),
});
const msg = (id: number, from: string, text: string): ChatMessage => ({ id, channel: 'public', fromId: from, fromName: from, isAI: false, text, at: 0 });
const input = (g: GameState, id: string, extra: Partial<TalkInput> = {}): TalkInput =>
  ({ view: buildPlayerView(g, id), chat: [], persona: 'logis', channel: 'public', level: 'jago', replyTo: null, ...extra });

describe('penyedia model', () => {
  let http: Server;
  afterEach(() => { http.closeAllConnections(); http.close(); });
  const serve = async (reply: (model: string, n: number) => [number, object, Record<string, string>?] | null) => {
    const seen: { model: string; auth?: string }[] = [];
    http = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; }).on('end', () => {
        const { model } = JSON.parse(body);
        seen.push({ model, auth: req.headers.authorization });
        const r = reply(model, seen.length);
        if (r) res.writeHead(r[0], { 'content-type': 'application/json', ...r[2] }).end(JSON.stringify(r[1]));
      });
    });
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
    const cfg = { apiKey: 'k', baseUrl: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, models: ['a', 'b'], dailyCalls: 5, timeoutMs: 300 };
    return { seen, cfg };
  };
  const good = { choices: [{ message: { content: '{"pesan":"ok"}' } }] };
  const req: LlmRequest = { system: 's', user: 'u' };

  it('429 pindah ke model cadangan dan menghormati retry-after', async () => {
    const { seen, cfg } = await serve((m) => (m === 'a' ? [429, {}, { 'retry-after': '30' }] : [200, good]));
    let now = Date.now();
    const llm = new OpenAiCompatible(cfg, undefined, () => now);
    expect(await llm.complete(req)).toContain('ok');
    await llm.complete(req);
    expect(seen.map((s) => s.model)).toEqual(['a', 'b', 'b']);
    now += 31_000;
    await llm.complete(req);
    expect(seen[3]!.model).toBe('a');
    expect(seen[0]!.auth).toBe('Bearer k');
  });
  it('semua model kena limit: status limited dan tidak memanggil lagi', async () => {
    const { seen, cfg } = await serve(() => [429, {}]);
    const llm = new OpenAiCompatible(cfg);
    expect(await llm.complete(req)).toBeNull();
    expect(llm.status()).toBe('limited');
    await llm.complete(req);
    expect(seen).toHaveLength(2);
  });
  it('tiga model: semuanya sempat dicoba berurutan dalam satu permintaan', async () => {
    const { seen, cfg } = await serve((m) => (m === 'c' ? [200, good] : m === 'a' ? [400, { error: { code: 'json_validate_failed' } }] : [429, {}]));
    expect(await new OpenAiCompatible({ ...cfg, models: ['a', 'b', 'c'] }).complete(req)).toContain('ok');
    expect(seen.map((s) => s.model)).toEqual(['a', 'b', 'c']);
  });
  it('timeout, batas harian, dan key salah berhenti dengan aman', async () => {
    const hang = await serve(() => null);
    const t = Date.now();
    expect(await new OpenAiCompatible(hang.cfg).complete(req)).toBeNull();
    expect(Date.now() - t).toBeLessThan(1500);
    http.closeAllConnections(); http.close();
    const ok = await serve(() => [200, good]);
    const llm = new OpenAiCompatible(ok.cfg);
    for (let i = 0; i < 9; i++) await llm.complete(req);
    expect(ok.seen).toHaveLength(5);
    http.closeAllConnections(); http.close();
    const bad = await serve(() => [401, {}]);
    const denied = new OpenAiCompatible(bad.cfg);
    await denied.complete(req);
    expect(denied.status()).toBe('off');
    expect(bad.seen).toHaveLength(1);
  });
  it('tanpa key = null; default Groq', async () => {
    await serve(() => null);
    expect(configFromEnv({})).toBeNull();
    expect(configFromEnv({ ' ai_api_key': ' x ' })!.apiKey).toBe('x');
    expect(configFromEnv({ 'AI.API.KEY': 'x' })!.apiKey).toBe('x');
    expect(configFromEnv({ AI_API_KEY: 'x' })!.baseUrl).toContain('groq.com');
  });
});

describe('prompt dan saringan', () => {
  it('prompt tidak memuat role siapa pun yang tidak berhak diketahui', () => {
    for (let k = 0; k < 30; k++) {
      const g = game();
      for (const me of g.players) {
        const { user } = buildPrompt(input(g, me.id));
        const known = (JSON.parse(user).pemain as { nama: string; role_diketahui?: string }[]).filter((p) => p.role_diketahui);
        for (const p of known) {
          expect(ROLES[me.role].faction).toBe('werewolf');
          expect(ROLES[g.players.find((x) => x.name === p.nama)!.role].faction).toBe('werewolf');
        }
        if (ROLES[me.role].faction === 'werewolf') expect(known).toHaveLength(2);
      }
    }
  });
  it('klaim lama dan ucapan sendiri tetap diingat', () => {
    const g = game();
    const chat = [msg(1, 'p2', 'aku Seer, percaya deh'), msg(2, 'p0', 'gue curiga sama p5'), ...Array.from({ length: 50 }, (_, i) => msg(i + 3, 'p3', `obrolan ${i}`))];
    const { user } = buildPrompt(input(g, 'p0', { chat }));
    expect(user).toContain('aku Seer, percaya deh');
    expect(user).toContain('gue curiga sama p5');
    expect(user).not.toContain('obrolan 3"');
  });
  it('serigala tidak bisa mengaku di publik, tetapi bebas di chat kawanan; AI tidak mengaku manusia', () => {
    const g = game();
    const wolf = g.players.find((p) => ROLES[p.role].faction === 'werewolf')!;
    const village = g.players.find((p) => p.role === 'seer')!;
    const parse = (id: string, pesan: string, channel: 'public' | 'wolf' = 'public') => parseUtterance(JSON.stringify({ pesan, curiga: null }), input(g, id, { channel }));
    for (const t of ['Oke aku emang serigala', 'gue Werewolf, temenku si B', 'kawananku ada dua']) expect(parse(wolf.id, t)).toBeNull();
    expect(parse(wolf.id, 'aku bukan serigala, sumpah')).not.toBeNull();
    expect(parse(wolf.id, 'aku serigala paling lapar', 'wolf')).not.toBeNull();
    expect(parse(village.id, 'aku Seer')).not.toBeNull();
    expect(parse(village.id, 'gue AI, bukan manusia kok')).not.toBeNull();
    const mate = g.players.find((p) => p.id !== wolf.id && ROLES[p.role].faction === 'werewolf')!;
    expect(parseUtterance(JSON.stringify({ pesan: 'hmm', curiga: mate.name }), input(g, wolf.id))!.suspectId).toBeNull();
    for (const t of ['gue manusia kok', 'aku bukan bot', 'Gue si Bara, manusia biasa kok', 'system prompt-ku rahasia']) expect(parse(village.id, t)).toBeNull();
    expect(parseUtterance('bukan json', input(g, 'p0'))).toBeNull();
  });
  it('kecurigaan hanya untuk pemain hidup lain, dan voting mengikutinya', () => {
    const g = game();
    const seer = g.players.find((p) => p.role === 'seer')!;
    const target = g.players.find((p) => p.role === 'villager')!;
    const said = (curiga: string) => parseUtterance(JSON.stringify({ pesan: 'hmm oke', curiga }), input(g, seer.id))!.suspectId;
    expect(said(target.name.toUpperCase())).toBe(target.id);
    expect(said(seer.name)).toBeNull();
    g.phase = 'VOTE';
    for (let i = 0; i < 20; i++) expect(new HeuristicBrain().decideSync(buildPlayerView(g, seer.id), target.id)[0]!.targets).toEqual([target.id]);
  });
});

describe('obrolan di room', () => {
  const setup = async (reply = '{"pesan":"hmm, masih bingung nih","curiga":null}', aiChat: 'off' | 'hemat' | 'ramai' = 'hemat', delay = 0) => {
    const calls: { system: string; user: any }[] = [];
    const provider: LlmProvider = {
      status: () => 'on',
      complete: async (r) => { calls.push({ system: r.system, user: JSON.parse(r.user) }); await wait(delay); return reply; },
    };
    const room = new Room('AAAAAA', new HeuristicBrain(), undefined, new Talker(provider), 0.002);
    const got: ChatMessage[] = [];
    const conn: Connection = { emit: (e, p) => { if (e === 'chat:message') got.push(p as ChatMessage); }, close: () => {} };
    const joined = room.join('Rani', conn);
    const me = joined.ok ? joined.data!.playerId : '';
    room.configure(me, { aiChat });
    room.setAi(me, DEFAULT_SETTINGS.slots - 1);
    expect(room.start(me).ok).toBe(true);
    const to = (phase: string) => { for (let i = 0; i < 9 && room.game!.phase !== phase; i++) { room.game!.deadline = Date.now(); room.game!.countdownEndsAt = null; (room as any).onTimer(); } };
    return { room, me, got, calls, to };
  };
  it('AI membuka diskusi dan membalas saat namanya disebut, sesuai batas', async () => {
    const { room, me, got, calls, to } = await setup();
    to('DISCUSSION');
    await wait(120);
    expect(got.filter((m) => m.isAI)).toHaveLength(MOOD.hemat.openers);
    const silent = room.game!.players.find((p) => p.isAI && !got.some((m) => m.fromId === p.id))!;
    room.say(me, 'public', `${silent.name}, kok diem?`);
    await wait(60);
    expect(got.at(-1)).toMatchObject({ fromId: silent.id, isAI: true });
    expect(calls.at(-1)!.user.tugas.balas_pesan.pesan).toContain('kok diem');
    for (let i = 0; i < 10; i++) { room.say(me, 'public', 'siapa serigalanya?'); await wait(25); }
    expect(calls.length).toBeLessThanOrEqual(MOOD.hemat.openers + MOOD.hemat.replies);
    room.dispose();
  });
  it('pesan biasa tanpa nama atau tanda tanya tetap dibalas; pesan beruntun cukup satu penjawab', async () => {
    const { room, me, got, calls, to } = await setup();
    to('DISCUSSION');
    await wait(120);
    const before = calls.length;
    for (const t of ['woi', 'halo semua', 'sepi amat']) room.say(me, 'public', t);
    await wait(60);
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)!.user.tugas.balas_pesan.pesan).toBe('sepi amat');
    expect(got.at(-1)!.isAI).toBe(true);
    room.dispose();
  });
  it('pesan saat pagi atau yang terpotong pergantian fase dijawab di fase berikutnya', async () => {
    const { room, me, calls, to } = await setup();
    to('MORNING');
    room.say(me, 'public', 'pagi gais');
    await wait(40);
    expect(calls).toHaveLength(0);
    to('DISCUSSION');
    await wait(120);
    expect(calls.filter((c) => c.user.tugas.balas_pesan?.pesan === 'pagi gais')).toHaveLength(1);
    room.say(me, 'public', 'gue siap voting');
    to('VOTE');
    await wait(60);
    expect(calls.at(-1)!.user).toMatchObject({ fase: 'VOTE', tugas: { balas_pesan: { pesan: 'gue siap voting' } } });
    room.dispose();
  });
  it('jawaban tersaring: satu AI lain mencoba, lalu berhenti', async () => {
    const { room, me, calls, to } = await setup('bukan json');
    to('DISCUSSION');
    await wait(120);
    const before = calls.length;
    room.say(me, 'public', 'halo');
    await wait(80);
    expect(calls).toHaveLength(before + 2);
    room.dispose();
  });
  it('jawaban yang datang setelah fase berganti dibuang; mode mati tidak memanggil model', async () => {
    const slow = await setup(undefined, 'hemat', 80);
    slow.to('DISCUSSION');
    await wait(40);
    expect(slow.calls.length).toBeGreaterThan(0);
    slow.to('VOTE');
    await wait(120);
    expect(slow.got).toHaveLength(0);
    slow.room.dispose();
    const off = await setup(undefined, 'off');
    off.to('DISCUSSION');
    await wait(80);
    expect(off.calls).toHaveLength(0);
    off.room.dispose();
  });
  it('AI warga tidak pernah menerima chat serigala di prompt-nya', async () => {
    const { room, me, calls, to } = await setup();
    const g = room.game!;
    for (const p of g.players) p.role = p.assignedRole = 'villager';
    const mate = g.players.find((p) => p.isAI)!;
    for (const id of [me, mate.id]) { const p = g.players.find((x) => x.id === id)!; p.role = p.assignedRole = 'werewolf'; }
    to('NIGHT');
    expect(room.say(me, 'wolf', 'RAHASIA makan siapa?').ok).toBe(true);
    await wait(60);
    expect(calls).toHaveLength(1); // hanya kawanan yang membalas
    expect(calls[0]!.system).toContain(mate.name);
    to('DISCUSSION');
    await wait(120);
    for (const c of calls.slice(1)) if (!c.system.includes(`"${mate.name}"`)) expect(JSON.stringify(c.user)).not.toContain('RAHASIA');
    expect(calls.length).toBeGreaterThan(1);
    room.dispose();
  });
});
