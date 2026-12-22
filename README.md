# NerveBay

Open the Mac launcher or run `npm start` and visit http://127.0.0.1:42731. Use `npm ci` and `npm run build` to rebuild from source.

Start in **Files**. Choose an app or search by name. Select **Instructions** for files such as AGENTS.md or CLAUDE.md, **Skills** for reusable tasks, or **Agents** for specialized assistants. Open a file to preview it. Choose **Edit file** to change or delete it. A shared file affects every location listed in the preview.

- **Map** shows files as dots around each app. Choose an app from the shared skills menu to see its connections. Select a neighbor to see what they share.
- **Review** compares identical text and different versions, checks skill details, finds broken links and flags global documents above 16 KiB. The comparison covers SKILL.md only. Plugin copies may be intentional.
- **Add skills** lets you choose an app, review a skill and link its entire folder. Only add trusted skills. Links expose supporting files and scripts too. **Compare all apps** shows the full table. A check means a file was found on disk, including plugin caches. The app does not test runtime compatibility or enable plugins.
- **History** undoes links created here and restores previous originals. Backups are stored locally under `~/.nervebay`. Restore recent changes first.

The scanner targets common user-level AI directories, selected workspace folders, and plugin caches. It skips project trees outside these roots, archives and staging folders. Use Rescan after external changes. No cloud service is required.

Run `npm test` for server tests and `node check-install.mjs` for an isolated browser installation test. With NerveBay running and Chrome installed, `node check-v2.mjs` checks the views against Joey’s local inventory and saves temporary screenshots.
