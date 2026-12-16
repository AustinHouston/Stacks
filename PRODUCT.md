# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Stacks is a desktop app built with Electron, so its design language is web (HTML/CSS/TypeScript), as in OpenTex. Nothing is built yet; this file records the concept agreed on 2026-12-16.

## Stack

Electron + TypeScript with electron-vite, the same as OpenTex, so OpenTex's reference import, DOI lookup, pdf.js viewer, themes, MCP server pattern and pixel-canvas code carry over. Its own git repo at `~/Documents/GitHub/Stacks`, beside OpenTex; code shared with OpenTex may later move into a shared package.

## Users

**Researchers like the author, first.** Scientists at national labs and universities who collect a few hundred to a few thousand papers, often on managed work laptops. They write in LaTeX (usually in OpenTex), read and mark up PDFs every day, and increasingly work alongside AI agents such as Claude Code.

The job: collect papers, find them again, read and mark them up, and cite them in what they write, across every project, with agents able to help.

Word and Overleaf writers are a later audience, not a first one.

## Product Purpose

Stacks is a citation manager and PDF library that goes with OpenTex but works on its own. It keeps papers between projects: you drop in PDFs or identifiers, group them into collections and project shelves, read and highlight them, and cite them from OpenTex.

Success: finding any paper you've saved is quick, reading and marking a PDF is effortless, citing from OpenTex takes one step, and an agent can search, read and propose additions to the library without the app getting in the way.

## Positioning

- **A library is a plain folder.** Metadata, notes and highlights are files any tool, script or agent can read, and git can version; a SQLite index is only a rebuildable cache. No database the user can't open.
- **Built for agents.** An MCP server, a CLI and documented files are part of the product, with agents' changes arriving as proposals the user accepts or rejects.
- **PDFs as easy as macOS Preview.** Instant opening, selection-based highlighting, and marks kept beside the PDF so the file itself never changes.
- **Pleasant to use.** An optional pixel-art Shelf view in the spirit of OpenTex's plugins, with a raccoon librarian.

## Operating Context

- **Libraries live anywhere:** a library is any folder containing a `stacks.json` marker. The usual setup is one big local library (for example `~/Stacks`) plus small libraries inside project folders (for example `<paper>/library/`).
- **Git:** project libraries, PDFs included, can live in a project's git repo. Git is for the user's own history and for moving between their own machines.
- **OpenTex:** finds a paper's project library by looking for `stacks.json` in or under the paper's folder, and its Citations tab searches the library and writes the entries a paper uses into that paper's `.bib`.
- **Agents:** Claude Code and similar tools work in the same folders, through the MCP server, the CLI, or the files directly.
- **Other tools around it:** Obsidian (each item's `notes.md` is a proper Obsidian page), Zotero, Mendeley and EndNote exports, BibTeX, and the user's own PDF readers.

## Capabilities and Constraints

Nothing is built. Decided for the first version:

- **Storage, hybrid:**
  - the folder is the truth: `items/<key>/item.json`, `notes.md` and `highlights.json`;
  - PDFs are named by content hash under `files/`;
  - a git-ignored `.cache/` holds the SQLite index and extracted text.
- **Formats:**
  - JSON for metadata, with a fixed key order and one field per line;
  - Markdown for notes, with a short YAML header that Stacks generates.
- **PDF marks:** highlights, notes and page edits are kept in a sidecar file and never written into the PDF. "Export annotated PDF" makes a marked-up copy.
- **Agents:** they propose changes, which wait in the Inbox (the "New arrivals" cart). The user accepts or rejects each one. Trusted agents may write directly if the user turns that on.
- **Views:** the table is the default. The Shelf view is optional.
- **Out of scope for now:** co-authors and sharing, including per-person highlights, shared libraries and collaborator sync.
- **Never iCloud Drive:** it evicts files to save space, which breaks the index.

Terms used in the product:

| Term | Meaning |
|---|---|
| *library* | a folder with a `stacks.json` marker |
| *project library* | a small library inside a project folder |
| *item* | one paper or other reference |
| *collection* | a group of items |
| *smart collection* | a saved search |
| *Inbox* / *New arrivals cart* | where new and proposed items wait |
| *Shelf view* / *Table view* | the two ways to see a library |
| *row* | a group of shelves |
| *shelf* | a collection or a project library |
| *book* | one item, shown on a shelf |
| *shelf sign* | the plaque showing where a shelf's files live: local, git or cloud |
| *raccoon librarian* | the character who lives in the Shelf view |
| *proposal* | an agent's suggested change |

Undecided:
- the spine colour scheme;
- the raccoon's name;
- the default location for a project library;
- whether copies of an item in two libraries ever sync automatically;
- the icon;
- the licence.

## Brand Commitments

- **Name:** Stacks. It must not use the OpenTex name or icon, which TRADEMARKS.md protects.
- **Character:** a raccoon librarian who potters about the Shelf view getting into harmless mischief. It never blocks the user and can be hidden.
- **Look the user asked for:**
  - pixel-art vibes like OpenTex's Writing Garden, Forest Timer and Starship plugins;
  - PDF handling closer to macOS Preview than to Adobe Acrobat.
- **Voice:** not decided. OpenTex's short, plain-English voice is the likely starting point.

## Evidence on Hand

- **Concept note:** `~/Documents/ORNLNotebook/Projects/Stacks - citation manager.md`. It covers the screens, features, agent tools, storage trade-offs and roadmap.
- **Code to reuse in OpenTex** (`~/Documents/GitHub/OpenTex`):
  - reference import: `src/renderer/src/refs-import.ts`;
  - DOI and arXiv lookup: `src/main/doi.ts` and `src/renderer/src/doi.ts`;
  - MCP server and the proposals pattern: `src/mcp/`;
  - pdf.js viewer: `src/renderer/src/pdfview.ts`;
  - text anchors for highlights: `src/shared/anchor.ts`;
  - themes: `src/renderer/src/themes/`;
  - pixel-canvas drawing: `plugins/writing-garden/garden.js` and `plugins/starship/starship.js`.
- **No users, testimonials, screenshots or benchmarks exist yet.** Don't invent any.

## Product Principles

1. **The library is the user's.** Plain files in folders the user chooses, readable without Stacks, and nothing leaves the machine unless the user asks.
2. **Agents are first-class, and the user decides.** Anything an agent can do is easy for it, and everything it changes is visible and reversible.
3. **PDFs should feel effortless.** Opening, reading, highlighting and quoting take no thought, and the PDF file itself is never altered.
4. **Playful, never in the way.** Charm lives in the Shelf view and the raccoon, never between the user and the task.
5. **Never lose work.** Rebuildable caches, untouched originals and plain formats come before speed or cleverness.

## Accessibility & Inclusion

No standard set yet. Agreed so far: animation (books sliding in, the raccoon) stops when the system's reduced-motion setting is on, and the raccoon can be hidden.
