# NerveBay

**One place to see, edit and share the instructions and skills your AI apps and agents use.**

AI apps such as Claude Code, Codex, Grok Build, Gemini and Hermes each keep their own Markdown files on your Mac: instructions like `CLAUDE.md` and `AGENTS.md`, and reusable skills in `SKILL.md`. NerveBay finds them and puts them in one dashboard. It runs only on your Mac, needs no account and sends nothing anywhere.

![The Files page, listing instructions and skills from several apps](docs/files.png)

_Screenshots use demo data._

## Start it

You need a Mac with [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/joeynyc/nervebay.git
cd nervebay
npm ci
npm run build
npm start
```

Then open http://127.0.0.1:42731. Use that exact address, because NerveBay rejects `localhost`. After the first build, you can double-click **Open NerveBay.command** instead.

To update later, run `git pull`, then `npm ci` and `npm run build`, and start it again.

## Which apps it finds

Claude Code, Codex, Gemini, Grok Build (formerly Cursor), Grok Build CLI, Copilot, Cline, OpenCode, OpenClaw, Hermes, OMP, Pi, Goose, Qwen, Devin, Factory, Antigravity and several others. It also finds the shared `~/.agents` folder that some apps read. You only see the apps that have files on your Mac.

## What each page does

| Page           | Use it to                                                              |
| -------------- | ---------------------------------------------------------------------- |
| **Files**      | Find, read, edit or delete a file                                      |
| **Map**        | See your apps and which skills they share                              |
| **Review**     | Find duplicates, mismatched versions, missing details and broken links |
| **Add skills** | Give an app a skill you already have                                   |
| **History**    | Undo edits, deletions and added skills                                 |

![The Map page, showing apps around a central hub](docs/map.png)

It stays quick with a big collection. On an Apple Silicon Mac with 5,000 test skills, a rescan took about 0.03 seconds. Files changed in the last minute, and files on network or external drives in another format, are read again on every scan, so those take longer.

## Link or copy?

When you add a skill to another app, you choose how:

- **Link:** both apps use the same folder, so an edit shows up in both.
- **Copy:** the app gets its own folder, which stays the same if the original changes.

NerveBay recommends **Copy** for skills that come from a plugin, because a plugin update can remove the original and break a link.

![Adding a plugin skill, with Copy recommended](docs/add.png)

## Is it safe?

- The server listens only on your own machine (`127.0.0.1`) and rejects requests from other websites.
- Every edit and deletion is backed up first in `~/.nervebay`, and you can undo it from **History**.
- The last list of files, with their names, descriptions and paths, is also kept in `~/.nervebay`, so the next launch can show it while it scans.
- If another program changed a file while you had it open, NerveBay refuses to save over it and keeps your text on screen.
- If a file changed after your edit, NerveBay asks before restoring over it and backs up the current version.
- Skills can contain scripts. Only add ones you trust.

Good to know:

- Deleting a skill moves its whole folder, scripts included, into the backup. If the folder is a Git project, holds other skills or sits outside a `skills` directory, only `SKILL.md` is removed.
- NerveBay follows linked skill folders, but ignores links inside a skill and only looks a few levels into a linked folder.
- When NerveBay opens, it shows the list from last time until its first scan finishes.
- NerveBay checks files on disk. It can't tell whether an app supports a skill or has it turned on.
- Undo newer changes to a file before older ones.

## How the code is organized

| File                         | What's in it                                                 |
| ---------------------------- | ------------------------------------------------------------ |
| `server.js`                  | Finds files, makes changes, keeps history and serves the app |
| `src.jsx`                    | Main app: Files, Map, the editor and History                 |
| `workspace.jsx`              | Review and Add skills                                        |
| `linediff.js`                | Finds the changed lines when you compare two files           |
| `style.css`, `workspace.css` | Styles for those two files                                   |
| `server.test.js`             | Server and file comparison tests                             |
| `check-install.mjs`          | Browser test of adding, editing and undoing                  |
| `check.mjs`, `check-v2.mjs`  | Quick browser checks against the copy you have running       |
| `docs/`                      | README images and the script that makes them                 |

The browser sends every action to one local endpoint, `POST /api`. The server makes the change and returns the full list. After an edit, or undoing one, it re-reads only that file. After any other change it checks every file again, but only reads the ones that may have changed.

## Test it

```sh
npm test                 # server tests
npm run build
node check-install.mjs   # browser test, needs Google Chrome
```

Both use temporary folders, so they never touch your real files.

## License

[MIT](LICENSE). The app icons in `public/icons` come from [Lobe Icons](https://github.com/lobehub/lobe-icons), also under the [MIT license](public/icons/LICENSE). App names and logos belong to their owners. NerveBay isn't affiliated with any of them.
