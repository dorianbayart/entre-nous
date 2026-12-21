// entrenous mcp: the commands of the CLI as the tools of an MCP server (stdio, JSON-RPC, one
// message per line). There is one list only: every command is a tool, with its options and its
// arguments, its help as description. A call runs the command itself, in another process, with
// --json: what a tool does is what the command does, and a new command is a new tool.
// Images received (get, wait…) are also given to the assistant, to be seen.
import { type ChildProcess, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import type { Command } from './commands.ts';
import type { Context } from './context.ts';
import { type CliKey, has, tr } from './i18n.ts';

/** The versions of the protocol this server speaks, the latest first. */
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** Images given to the assistant: those it can read, not too big. */
const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const IMAGE_MAX = 5 * 1024 * 1024;
/** A long call (wait, ask…) tells the client it is still there. */
const PROGRESS_EVERY = 15_000;

export interface Positional {
  /** Its name in the tool's arguments: `file` or `files`. */
  key: string;
  many: boolean;
  required: boolean;
  /** As in the usage line: FILE, ITEM… */
  placeholder: string;
  /** `[TEXT | -]`: `-` would read the standard input, which a tool call has not. */
  stdin: boolean;
}

/** The arguments of a command, from its usage line: `[FILE…]`, `ITEM… | --all`, `[TEXT | -]`. */
export function positionals(c: Command): Positional[] {
  const alternative = /\|\s*--/.test(c.args); // `ITEM… | --all`: the option does without them
  const stdin = /\|\s*-\]/.test(c.args);
  const usage = c.args.replace(/\s*\|\s*--[\w-]+/g, '').replace(/\s*\|\s*-(?=\])/g, '');
  return usage
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const m = /^(\[)?([A-Z]+)(…)?\]?$/.exec(token);
      if (!m) throw new Error(`${c.name}: usage “${c.args}” not understood`);
      const many = !!m[3];
      const key = m[2].toLowerCase() + (many ? 's' : '');
      return { key, many, required: !m[1] && !alternative, placeholder: m[2], stdin };
    });
}

/** The global option --group, unless the command takes a group as argument (use, leave). */
const takesGroup = (c: Command) => positionals(c).some((p) => p.key === 'group');

/** The tool of a command: its name, its help, the JSON schema of its arguments. */
export function tool(c: Command) {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const p of positionals(c)) {
    const key = `arg.${p.placeholder}`;
    const description = has(key) ? tr(key as CliKey) : p.placeholder;
    properties[p.key] = p.many ? { type: 'array', items: { type: 'string' }, description, ...(p.required ? { minItems: 1 } : {}) } : { type: 'string', description };
    if (p.required) required.push(p.key);
  }
  for (const [name, o] of Object.entries(c.options)) {
    if (c.mcp?.hide?.includes(name)) continue;
    properties[name] = { type: o.type, description: tr(o.desc, o.descVars) };
  }
  if (!takesGroup(c)) properties.group = { type: 'string', description: tr('opt.group') };
  required.push(...(c.mcp?.required ?? []));
  return {
    name: c.name,
    title: tr(c.summary),
    description: [tr(c.summary), c.long && tr(c.long), c.mcp?.note && tr(c.mcp.note)].filter(Boolean).join('\n\n'),
    inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false },
    annotations: { title: tr(c.summary), readOnlyHint: !!c.readOnly, destructiveHint: !!c.destructive, openWorldHint: true },
  };
}

class BadArgs extends Error {}

/** The command line of a tool call: `send --json --share -- a.pdf b.pdf`. */
export function commandLine(c: Command, input: Record<string, unknown> = {}): string[] {
  const bad = (key: string) => new BadArgs(tr('mcp.badArg', { arg: key }));
  const pos = positionals(c);
  const flags: string[] = [];
  for (const [key, v] of Object.entries(input)) {
    if (v === undefined || v === null || pos.some((p) => p.key === key)) continue;
    if (key === 'group' && !takesGroup(c)) {
      if (typeof v !== 'string') throw bad(key);
      flags.push(`--group=${v}`);
      continue;
    }
    const o = c.options[key];
    if (!o || c.mcp?.hide?.includes(key)) throw bad(key);
    if (o.type === 'boolean') {
      if (typeof v !== 'boolean') throw bad(key);
      if (v) flags.push(`--${key}`);
    } else {
      if (typeof v !== 'string' && typeof v !== 'number') throw bad(key);
      // a tool's result is its standard output: no content can go there
      if (key === 'output' && v === '-') throw new BadArgs(tr('mcp.noStdout'));
      flags.push(`--${key}=${v}`);
    }
  }
  const values: string[] = [];
  for (const p of pos) {
    const v = input[p.key];
    if (v === undefined || v === null) continue;
    const list = p.many ? v : [v];
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string' || (p.stdin && x === '-'))) throw bad(p.key);
    values.push(...(list as string[]));
  }
  // after --, an argument may start with a dash (an id in base64url)
  return [c.name, '--json', ...flags, '--', ...values];
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** The images among the items of a result (saved files with a path): to be seen by the assistant. */
async function images(stdout: string): Promise<Content[]> {
  const found: Content[] = [];
  const visit = async (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) await visit(x);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.path === 'string' && IMAGES.has(o.mime as string) && typeof o.size === 'number' && o.size <= IMAGE_MAX) {
        const data = await readFile(o.path).catch(() => null);
        if (data) found.push({ type: 'image', data: data.toString('base64'), mimeType: o.mime as string });
      }
    }
  };
  for (const line of stdout.split('\n')) {
    try {
      await visit(JSON.parse(line));
    } catch {
      // not JSON: a text (get prints it as it is)
    }
  }
  return found;
}

/** Serves the commands as MCP tools on stdin/stdout, until the client goes away. */
export async function serve(ctx: Context, commands: Command[], version: string): Promise<number> {
  const tools = commands.filter((c) => !c.mcp?.skip);
  const script = process.argv[1];
  const running = new Map<string | number, ChildProcess>();
  const background = new Set<ChildProcess>(); // invitations waiting for their device
  const killAll = () => {
    for (const child of [...running.values(), ...background]) child.kill('SIGINT');
  };
  process.on('exit', killAll);

  const write = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');
  const reply = (id: string | number, result: unknown) => write({ jsonrpc: '2.0', id, result });
  const fail = (id: string | number | null, code: number, message: string) => write({ jsonrpc: '2.0', id, error: { code, message } });

  async function call(id: string | number, params: any) {
    const c = tools.find((x) => x.name === params?.name);
    if (!c) return fail(id, -32602, tr('mcp.unknownTool', { name: String(params?.name) }));
    let args: string[];
    try {
      args = commandLine(c, params.arguments ?? {});
    } catch (e: any) {
      if (!(e instanceof BadArgs)) throw e;
      return reply(id, { content: [{ type: 'text', text: e.message }], isError: true });
    }
    const child = spawn(process.execPath, [script, '--home', ctx.g.home, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    running.set(id, child);
    let stdout = '';
    let stderr = '';
    child.stdout!.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr!.setEncoding('utf8').on('data', (d) => (stderr += d));
    const token = params._meta?.progressToken;
    let ticks = 0;
    const progress = token !== undefined ? setInterval(() => write({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: ++ticks } }), PROGRESS_EVERY) : undefined;
    const exited = new Promise<number>((resolve) => child.on('close', (code) => resolve(code ?? 1)));
    // an invitation: its link at once, then it waits for its device in the background
    const firstLine = c.mcp?.early ? new Promise<void>((resolve) => child.stdout!.on('data', () => stdout.includes('\n') && resolve())) : null;
    const code = await (firstLine ? Promise.race([firstLine.then(() => null), exited]) : exited);
    clearInterval(progress);
    if (!running.has(id)) return; // cancelled by the client: no answer
    running.delete(id);
    if (code === null) {
      background.add(child);
      exited.then(() => background.delete(child));
      return reply(id, { content: [{ type: 'text', text: stdout.split('\n')[0] }] });
    }
    if (code !== 0) {
      const text = (stderr.trim() || stdout.trim()).replace(/^✗ /, '') + `\n(${tr('mcp.exitCode', { code })})`;
      return reply(id, { content: [{ type: 'text', text }], isError: true });
    }
    const content: Content[] = [{ type: 'text', text: stdout.trim() || '{"ok":true}' }, ...(await images(stdout))];
    if (stderr.trim()) content.push({ type: 'text', text: stderr.trim() }); // warnings
    reply(id, { content });
  }

  async function handle(msg: any) {
    const { id, method, params } = msg ?? {};
    const request = id !== undefined && id !== null;
    try {
      switch (method) {
        case 'initialize': {
          const asked = params?.protocolVersion;
          return reply(id, {
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'entrenous', title: 'Entre Nous', version },
            instructions: tr('mcp.instructions'),
          });
        }
        case 'ping':
          return reply(id, {});
        case 'tools/list':
          return reply(id, { tools: tools.map(tool) });
        case 'tools/call':
          return await call(id, params);
        case 'notifications/cancelled': {
          const child = running.get(params?.requestId);
          running.delete(params?.requestId);
          child?.kill('SIGINT');
          return;
        }
        default:
          if (request) fail(id, -32601, `Method not found: ${method}`);
      }
    } catch (e: any) {
      if (request) fail(id, -32603, String(e?.message ?? e));
    }
  }

  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      fail(null, -32700, 'Parse error');
      continue;
    }
    // several at once (older clients): each on its own; calls run side by side
    for (const m of Array.isArray(msg) ? msg : [msg]) void handle(m);
  }
  // the client went away: nothing more to wait for
  killAll();
  return 0;
}
