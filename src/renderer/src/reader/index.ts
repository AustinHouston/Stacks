// STUB, owned by the reader agent.
import { AppHost, Mountable } from '../contracts'

export const reader: Mountable & { open(key: string): void; close(): void } = {
  mount: (el) => void (el.textContent = 'Reader (not built yet)'),
  setVisible: () => undefined,
  open: () => undefined,
  close: () => undefined
}
export const peek = { toggle: (_key: string, host: AppHost) => host.status('Quick peek is not built yet.'), isOpen: () => false }
