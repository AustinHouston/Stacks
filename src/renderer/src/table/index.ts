// STUB, owned by the table-window agent. Exports the four Mountables the shell expects.
import { Mountable } from '../contracts'

const stub = (label: string): Mountable => ({ mount: (el) => void (el.textContent = `${label} (not built yet)`) })
export const sidebar = stub('Sidebar')
export const table = stub('Table')
export const inspector = stub('Inspector')
export const quickAdd = stub('+ Add')
