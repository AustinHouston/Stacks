// How the page's modules plug into the shell (main.ts) and into each other. Each module is built
// separately against these interfaces; change them only with every user in mind.
import { Item, StacksApi } from '../../shared/types'
import { Store } from './store'

/** What every module gets. */
export interface AppHost {
  api: StacksApi
  store: Store
  /** Open an item's PDF in the reader (full middle column), at a 1-based page when given. */
  openReader(key: string, page?: number): void
  /** Close the reader and go back to the list view (table or shelves) it came from. */
  closeReader(): void
  /** Quick Look–style peek at an item's PDF over the current view (spacebar). Toggles. */
  peek(key: string): void
  /** Add files by absolute path (a drop), into a collection when given, else to New arrivals. Reports in the status bar
   *  and selects what was added, so the filled-in citation shows in the inspector. */
  addFiles(paths: string[], collection?: string): Promise<void>
  /** While files are dragged over the window: name the collection the drop would go to (null = New arrivals). */
  dropHint(collectionName: string | null): void
  /** Select an item and show the inspector. In the Shelf view, where the inspector is normally hidden, it slides in
   *  over the right edge until closed (Esc or its close button) or the view changes. */
  showInspector(key: string): void
  /** Ask, then move papers to the system Trash (their folders and PDFs). Resolves true if they were moved. */
  trashItems(keys: string[]): Promise<boolean>
  /** Discard agent proposals. They leave every view at once, but are only thrown out (rejectProposal, which moves
   *  them to the system Trash) once the status bar's 10-second Undo has passed, so Undo loses nothing. */
  discardProposals(items: Item[]): void
  /** Show a short message in the status bar (announced to screen readers). With `undo`, an Undo button shows beside
   *  it for 10 s and runs the callback once. With `error`, the message stays until dismissed or replaced. */
  status(text: string, opts?: StatusOptions): void
}

export interface StatusOptions {
  undo?: () => void | Promise<void>
  error?: boolean
}

/** A module mounted into one region of the window. */
export interface Mountable {
  mount(el: HTMLElement, host: AppHost): void
  /** Called when its region becomes visible or hidden (the shelf stops drawing while hidden). */
  setVisible?(on: boolean): void
}

// ---------- Table window (src/renderer/src/table/) ----------
// table/index.ts exports: sidebar, table, inspector, quickAdd: Mountable

// ---------- Reader (src/renderer/src/reader/) ----------
// reader/index.ts exports: reader: Mountable & { open(key: string, page?: number): void; close(): void }
//                          peek: { toggle(key: string, host: AppHost): void; isOpen(): boolean }

// ---------- Shelf view (src/renderer/src/shelf/) ----------
// shelf/index.ts exports: shelf: Mountable

// ---------- Pixel drawing, shared by the shelf and the raccoon ----------

/** Fill a rectangle in art pixels (whole numbers) with a CSS colour. */
export type Paint = (x: number, y: number, w: number, h: number, color: string) => void

/** Colours drawn from the current theme, plus fixed pixel-art tones. Built by shelf/palette.ts. */
export interface PixelPalette {
  bg: string // the room's wall
  floor: string
  wood: string
  woodTop: string
  woodDark: string
  shadow: string
  ink: string // text on signs and spines
  paper: string
  accent: string
  [extra: string]: string
}

// ---------- Raccoon librarian (src/renderer/src/raccoon/) ----------
// raccoon/index.ts exports: createRaccoon(host: RaccoonHost): Raccoon

/** A plank of a shelf, in art pixels. Books stand on y (the plank's top surface). */
export interface Plank {
  x0: number
  x1: number
  y: number
}

/** The scene as the raccoon needs to know it: where it can walk, climb, nap and poke about. */
export interface StageGeometry {
  /** Which scene is showing: the hall of stack ends, one collection's room, or the triage room. */
  scene: 'hall' | 'room' | 'triage'
  width: number // art pixels of the visible scene
  height: number
  floorY: number // y of the floor the raccoon walks on
  planks: Plank[] // every visible shelf plank
  bookcaseTops: Plank[] // tops of bookcases (napping spots)
  cart: { x: number; y: number; w: number; h: number } | null // New arrivals cart
  signs: { x: number; y: number; w: number; h: number; unpushed: boolean }[] // project signs (stack ends in the hall)
  /** The room's door (rooms and triage), where the raccoon comes in after you. */
  door: { x: number; y: number; w: number; h: number } | null
  /** Optional extras for scene-specific bits; the raccoon makes do without them. */
  rug?: { x0: number; x1: number } // the hall runner's extent along the floor
  lamp?: { x: number; y: number; w: number; h: number } // the room's reading lamp
  table?: { x: number; y: number; w: number; h: number } // the triage table
  crates?: { x: number; y: number; w: number; h: number }[] // the triage crates
  /** The book spines on a plank near x, for pulling one out or dusting it. */
  bookNear(x: number, y: number): { x: number; y: number; w: number; h: number; item: Item } | null
}

export interface RaccoonHost {
  geometry(): StageGeometry
  palette(): PixelPalette
  /** Ask the shelf to redraw at its next frame. */
  requestRedraw(): void
  /** A rectangle the raccoon must not cover right now (the book under the pointer), or null. */
  avoid(): { x: number; y: number; w: number; h: number } | null
}

export type RaccoonEvent =
  | 'arrivals' // new items arrived on the cart
  | 'shelved' // the user put a book on a shelf
  | 'shelf-full' // a shelf filled up
  | 'new-plank' // a shelf grew a plank
  | 'duplicate'
  | 'retracted'
  | 'agent-proposal'
  | 'unpushed' // a project shelf has commits to push
  | 'search-empty'
  | 'scene' // the scene changed (entered a room, went back to the hall): re-read geometry and come in

export interface Raccoon {
  /** Advance the animation to time `now` (ms). Returns true when it changed and needs drawing. */
  tick(now: number): boolean
  /** Draw at its current position. Called after the scene is drawn. */
  draw(paint: Paint): void
  react(e: RaccoonEvent): void
  /** Is the art pixel (x, y) on the raccoon? */
  hit(x: number, y: number): boolean
  click(): void
  /** Night (desk lamp, flashlight) by the local clock; the shelf may dim the room. */
  readonly night: boolean
}
