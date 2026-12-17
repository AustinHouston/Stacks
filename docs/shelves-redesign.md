# Shelves redesign

Agreed 2026-12-17. The first Shelves view looked like a chart drawn as shelves: squeezed into a narrow column, two small bookcases per row, unreadable 3×5 spine labels, flat brown on dark, a tiny raccoon. This plan replaces it.

## Jobs

Browse to pick a paper, and file and triage new papers.

## Shape

Shelves is a toolbar toggle; Table stays the default. Both Shelves levels fill the window: the sidebar and inspector hide, the toolbar (search, Table/Shelves, Add) stays.

### 1. Overview: the library hall

- Side-on view. You stand in the main aisle, facing the ends of stacks with aisles between them.
- An ornate red pixel rug runs down the main aisle.
- Behind the New arrivals cart is a reading nook: a fireplace on a chimney breast (mantel clock, candles, books, a ship painting above), two green armchairs, and a little table with two coffee cups.
- The New arrivals cart stands on the far left.
- Every collection gets a stack: Projects first, then Reading, each group under a hanging sign. One row; scroll sideways when there are many.
- Each stack end shows the name (crisp app font), the paper count, and the git sign for projects.
- Every stack is the same size; the count on its card says how big it is. Each collection has its own enamel colour.
- Looking down each aisle you see books on one side only (one-point perspective): every stack shows the side that faces the middle of the hall, so where two sides face each other in the middle aisle, both show. Those shelves fill in as the collection grows. The hall has one floor: its boards run from the front back between the stacks to the wall, which stands where the stacks end, and the far floor lies in their shade.
- Drag a book from the cart onto a stack end to file it there. Drop a PDF on a stack end to add it straight into that collection.
- Search lights up stacks with hits and shows how many matched.
- Click a stack end to look along that collection's shelf.

### 2. Shelf: one collection, up close

- Not a separate room: the same stack, turned to show its long side, with its carved end (card, medallion or git sign, its wood and enamel) at the left. The enamel runs along the crown.
- Behind it is the library's interior: the far side of a gothic nave. Clustered piers rise to capitals; the vault's ribs fan up from them to gilded bosses; pointed wall ribs frame stained-glass lancets with a rose, over a triforium and the arcade into the side aisle. Through each arch is a corner of the library in the side aisle, different from its neighbours: bookcases with a ladder, a reading table with a green lamp, a globe, a tapestry and lectern, a saint in a niche, a card catalogue. Every stack is three shelves high and stands in front of the lower part of the windows, since the books come first; the vault always shows above it; by day light slants in from the windows, at night the glass goes dark.
- Spines are pixel books with the family name and year in the crisp app font (option C of the spine study). The status bar's appearance popover offers "Stacked letters" instead: upright capitals one under another. A name too long for the spine is cut with "…" (the full name is on the card). No author: the first word of the title. No year: "n.d.".
- Order is by hand. It is saved in `collections.json`, so it syncs over git. New books go at the end of the last shelf. Existing collections start sorted by year, once. A paper in two collections keeps a separate place in each.
- Drag a book along the shelf to move it; the order is saved. Drop a PDF on a shelf to add it at that spot.
- Click a book: it slides out and a card with its details and actions appears beside it, with "Open in inspector". Double-click opens the reader; Space peeks.
- A big collection gets a longer stack, section after section; scroll sideways along it.
- Kept from before: reading ribbon, dusty spine (never opened), gold band (starred), outline book (no PDF).
- Back out with the stack's end on the left, Esc, or "Shelves › Name" in the toolbar.
- Right-click a book: Remove from collection (and the other item actions).

### 3. Triage room (opened from the cart)

- New books on a table; every collection is a labelled crate along the wall.
- Drag a book onto a crate to file it there.
- Guessed citations (items left in the Inbox because their details weren't verified) are marked.

### 4. Raccoon

- Lives in both the hall (rug, aisle) and the shelf and triage views, and follows you in.
- Drawn about one shelf tall.
- Unchanged rules: never blocks a click, sits still with reduced motion, can be turned off.

## Build

1. Commit the current state as a baseline so the redesign can be undone.
2. Rebuild `shelf/*` layout and drawing for the hall, rooms and triage room. Reuse the theme palettes, file-drop handling, drag and drop, and the raccoon's behaviour.
3. Redraw the raccoon sprites at the new size.
4. Core: hand order in `collections.json` and an API call to save it, with tests.

## Done

- Checked in the browser preview at 1024 and 1440 px wide, light and dark themes, with the sample library plus a 300-paper collection.
- Typecheck, tests and build pass.
- Then the user reacts to the working version and we iterate.

## Out of scope for now

Spine colour rule, OCR for scans, PDF page rotate/merge, annotated PDF export, multiple PDF tabs, the MCP server.

### Light

- The library's light follows the local clock: day, a warm dusk (17:30–20:00 and 06:00–07:30), and night (20:00–06:00) with the windows dark and the lamps lit. The raccoon follows the same clock. The appearance popover can fix it to Day or Night instead.
