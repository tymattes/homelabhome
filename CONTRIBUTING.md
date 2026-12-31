# Contributing

## Setup

Node 22 or newer. The image and CI use 24.

```sh
npm install
npm run dev
```

The page is on <http://localhost:5173>, and the server on 7171 with its data in `./data`,
which git ignores. If something else has 7171, `PORT=7272 npm run dev` moves the server and
the page follows. The first start writes the demo board.

To work on a copy of your own board, `npm run board:pull -- http://<your server>:7171` saves
its backup to `local/board.json` and fills an empty `./data` from it. Add `--replace` to
move an existing `./data` aside first. That backup holds your keys; git ignores `local/` too.

## Before a pull request

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

CI runs the first three, and builds the image. Add a test with a bug fix. When a decision in
[docs/design.md](docs/design.md) changes, change it there in the same pull request.

## No real addresses

`test/no-private-addresses.test.ts` reads every file git tracks, or would add, and fails on a
private or LAN address. In examples, tests and screenshots use the documentation ones:
`192.0.2.x` and `*.example.lan`.

## Where things are

| Path | What it is |
|---|---|
| `src/server` | Hono: `services.yaml` (`store.ts`), the address check (`status.ts`), which app is at an address (`detect.ts`), logos (`logos.ts`), backup and restore (`backup.ts`), who may call the API (`guard.ts`), the API (`app.ts`) |
| `src/client` | React: the board by category and by host, its tiles, and the add/edit, hosts and restore windows |
| `src/shared` | Types both sides use, which address and host a service has, and the integration contract |
| `src/*/integrations` | The integrations, one module per app |

## Adding an integration

[docs/integrations.md](docs/integrations.md) goes through it, file by file.
