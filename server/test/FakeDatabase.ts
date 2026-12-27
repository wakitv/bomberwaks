import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Answers like the REST interface of Upstash: a command as a JSON list goes in, and its result comes out. */
export class FakeDatabase {
  readonly token = 'the-right-token';
  /** What is stored for the leaderboards of duels and squads, and for the bots. */
  readonly hashes = new Map([['bomberwaks:ranking', new Map<string, string>()], ['bomberwaks:ranking:squad', new Map<string, string>()], ['bomberwaks:bots', new Map<string, string>()]]);
  readonly hash = this.hashes.get('bomberwaks:ranking')!;
  readonly commands: string[][] = [];
  url = '';
  private server: Server | null = null;

  async open(): Promise<void> {
    this.server = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      const [status, content] = this.answer(request.headers.authorization, body);
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(content));
    });
    await new Promise<void>((done) => this.server!.listen(0, '127.0.0.1', done));
    this.url = `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  close(): void {
    this.server?.close();
  }

  private answer(authorization: string | undefined, body: string): [status: number, content: object] {
    if (authorization !== `Bearer ${this.token}`) return [401, { error: 'WRONGPASS invalid or missing auth token' }];
    const command = JSON.parse(body) as string[];
    this.commands.push(command);
    const [name, key, ...rest] = command;
    const hash = this.hashes.get(key!);
    if (!hash) return [400, { error: `ERR unexpected key ${key}` }];
    switch (name) {
      case 'HGETALL':
        return [200, { result: [...hash].flat() }];
      case 'HSET':
        for (let i = 0; i < rest.length; i += 2) hash.set(rest[i]!, rest[i + 1]!);
        return [200, { result: rest.length / 2 }];
      case 'HDEL':
        return [200, { result: rest.filter((field) => hash.delete(field)).length }];
      default:
        return [400, { error: `ERR unknown command ${name}` }];
    }
  }
}
